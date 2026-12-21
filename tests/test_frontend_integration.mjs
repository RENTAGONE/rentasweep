// BE-08 frontend integration test: built assets, app shell, CSP and preserved
// legacy routes, using the Worker and a local ASSETS binding shim.
//
//   node tests/test_frontend_integration.mjs

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { workspaceHtml, pageHtml } from "../cloudflare_app/src/html_assets.js";
import { makeD1, openDatabase } from "./lib/d1_sqlite.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const schema = readFileSync(join(root, "cloudflare_app", "schema.sql"), "utf8");
const publicDir = join(root, "cloudflare_app", "public");
const HOST = "https://staging.rentasweep.test";
const SECRET = "staging-session-secret-fe08";

let passed = 0;
function check(name, condition, detail = "") {
  if (!condition) {
    console.error("not ok " + name + (detail ? " :: " + detail : ""));
    process.exitCode = 1;
    return;
  }
  passed += 1;
  console.log("ok " + name);
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

// Minimal stand-in for the Cloudflare ASSETS binding.
const ASSETS = {
  async fetch(input) {
    const req = new Request(input);
    const pathname = decodeURIComponent(new URL(req.url).pathname);
    const rel = normalize(pathname).replace(/^([/\\])+/, "");
    const file = resolve(publicDir, rel);
    if (!file.startsWith(publicDir) || !existsSync(file) || !statSync(file).isFile()) {
      return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
    }
    const data = readFileSync(file);
    return new Response(data, { status: 200, headers: { "content-type": TYPES[extname(file)] || "application/octet-stream" } });
  },
};

const db = openDatabase(":memory:");
db.exec(schema);
const env = {
  DB: makeD1(db),
  ASSETS,
  SESSION_HMAC_SECRET: SECRET,
  PUBLIC_ORIGIN: HOST,
  LATEST_VERSION: "1.1.2-staging",
  PAYMENTS_ENABLED: "true",
};

async function request(targetEnv, path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!options.noOrigin && !Object.prototype.hasOwnProperty.call(headers, "origin")) headers.origin = HOST;
  return worker.fetch(
    new Request(HOST + path, { method: options.method || "GET", headers }),
    targetEnv,
    { waitUntil() {} }
  );
}

const siteHtmlPath = join(publicDir, "next", "index.html");
const shellHtmlPath = join(publicDir, "next", "workspace", "index.html");
check("Vite spike build output exists", existsSync(siteHtmlPath) && existsSync(shellHtmlPath), siteHtmlPath);

if (existsSync(siteHtmlPath) && existsSync(shellHtmlPath)) {
  const siteHtml = readFileSync(siteHtmlPath, "utf8");
  const shellHtml = readFileSync(shellHtmlPath, "utf8");
  const hashedMatch = siteHtml.match(/\/next\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{6,}\.(?:js|css)/);
  check("public build references hashed assets", Boolean(hashedMatch), siteHtml.slice(0, 200));

  const site = await request(env, "/next/");
  const siteBody = await site.text();
  check("built public site served at /next/", site.status === 200 && siteBody.includes("<title>RentaSweep | Website audit and lead workspace</title>") && siteBody.includes('name="robots" content="index,follow"') && siteBody.includes('property="og:image" content="/og-card.png"') && siteBody.includes("/next/assets/"), String(site.status));
  check("built public site has HTML security headers", site.headers.get("content-security-policy") && site.headers.get("x-content-type-options") === "nosniff" && site.headers.get("x-frame-options") === "DENY" && site.headers.get("referrer-policy") === "no-referrer" && site.headers.get("cache-control") === "no-cache", JSON.stringify({ csp: Boolean(site.headers.get("content-security-policy")), cache: site.headers.get("cache-control") }));

  if (hashedMatch) {
    const asset = await request(env, hashedMatch[0]);
    const assetBody = await asset.text();
    check("hashed Vite asset loads from ASSETS", asset.status === 200 && assetBody.length > 20 && String(asset.headers.get("content-type")).includes("javascript"), String(asset.status));
    check("hashed asset is immutable-cached", asset.headers.get("cache-control") === "public, max-age=31536000, immutable", String(asset.headers.get("cache-control")));
  }

  // The built apps must be wired to the real API, not a placeholder. Vite
  // shares one API chunk between the site and workspace entries.
  const jsAssets = readFileSync(join(publicDir, "next", "index.html"), "utf8")
    .concat(readFileSync(join(publicDir, "next", "workspace", "index.html"), "utf8"))
    .match(/\/next\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{6,}\.js/g) || [];
  const bundleSet = [...new Set(jsAssets)];
  const allJs = bundleSet.map((p) => {
    const file = join(publicDir, p.replace(/^\/next\//, "next/"));
    return existsSync(file) ? readFileSync(file, "utf8") : "";
  }).join("\n");
  const missingEndpoints = [
    "/api/auth/me", "/api/auth/device/approve", "/api/auth/device/revoke", "/api/auth/profile",
    "/api/auth/request-code", "/api/auth/signup", "/api/auth/verify", "/api/auth/logout",
    "/api/leads", "/api/leads/status", "/api/leads/add-manual", "/api/leads/bulk", "/api/leads/delete",
    "/api/leads/pitch", "/api/leads/hunt-owner", "/api/leads/export", "/api/leads/push-webhook", "/api/leads/test-webhook",
    "/api/dnc", "/api/agency/profile", "/api/branches/mint", "/api/branches/summary", "/api/referrals",
    "/api/upgrades/request", "/api/upgrades/mine", "/api/sandbox", "/api/config", "/api/health",
  ].filter((p) => !allJs.includes(p));
  check("built bundles call the real API endpoints", bundleSet.length >= 2 && missingEndpoints.length === 0, "http " + bundleSet.join(",") + " missing " + missingEndpoints.join(","));
  check("no frontend bundle calls the removed branch invite endpoint", !allJs.includes("/api/branches/members"), "branches/members");

  // /workspace/* always serves the shell; /workspace follows the opt-in flag.
  for (const tabPath of ["/workspace/overview", "/workspace/leads", "/workspace/tools", "/workspace/agency", "/workspace/account", "/workspace/leads/123"]) {
    const route = await request(env, tabPath);
    const routeBody = await route.text();
    check("/workspace/* serves the application shell: " + tabPath, route.status === 200 && routeBody === shellHtml && Boolean(route.headers.get("content-security-policy")) && route.headers.get("cache-control") === "no-store", String(route.status));
  }

  const legacyWorkspace = await request(env, "/workspace");
  const legacyBody = await legacyWorkspace.text();
  check("/workspace keeps legacy HTML by default", legacyWorkspace.status === 200 && legacyBody === workspaceHtml, String(legacyWorkspace.status));

  const nextEnv = { ...env, NEW_FRONTEND_ENABLED: "true" };
  const newWorkspace = await request(nextEnv, "/workspace");
  const newBody = await newWorkspace.text();
  check("NEW_FRONTEND_ENABLED=true serves the shell at /workspace", newWorkspace.status === 200 && newBody === shellHtml, String(newWorkspace.status));
}

// Preserved Worker routes.
{
  const device = await request(env, "/workspace/device?code=RS-1234");
  const deviceBody = await device.text();
  check("/workspace/device keeps the device page", device.status === 200 && deviceBody.includes("Approve a device"), String(device.status));

  const health = await request(env, "/api/health");
  const healthData = await health.json();
  check("API routing still works", health.status === 200 && healthData.ok === true && healthData.version === "1.1.2-staging", JSON.stringify(healthData));

  const cfg = await request(env, "/api/config");
  check("API /api/config still returns JSON CSP", cfg.status === 200 && String(cfg.headers.get("content-security-policy") || "").includes("default-src 'self'"), String(cfg.status));

  const hqAnon = await request(env, "/hq");
  const hqAnonBody = await hqAnon.text();
  check("/hq stays cloaked for anonymous users", hqAnon.status === 404 && !hqAnonBody.includes("<title>Owner") && Boolean(hqAnon.headers.get("content-security-policy")), String(hqAnon.status));

  db.prepare("INSERT INTO users (email, plan, role, status, token_version, created_at) VALUES (?, 'OWNER', 'owner', 'active', 1, ?)").run("fe08owner@staging.rentasweep.invalid", new Date().toISOString());
  const owner = db.prepare("SELECT id, token_version FROM users WHERE email = ?").get("fe08owner@staging.rentasweep.invalid");
  const ownerCookie = "rs_session=" + owner.id + "." + (await __test.hmacHex(SECRET, owner.id + ":" + owner.token_version));
  const hqOwner = await request(env, "/hq", { headers: { cookie: ownerCookie } });
  const hqOwnerBody = await hqOwner.text();
  check("/hq stays available to the OWNER session", hqOwner.status === 200 && hqOwnerBody.toLowerCase().includes("owner"), String(hqOwner.status));
  check("/hq owner HTML has CSP", Boolean(hqOwner.headers.get("content-security-policy")) && hqOwner.headers.get("cache-control") === "no-store", String(hqOwner.headers.get("cache-control")));

  const proof = await request(env, "/p/seedpf78014");
  const proofBody = await proof.text();
  const proofCsp = String(proof.headers.get("content-security-policy") || "");
  check("Worker-rendered Proof Card still works", proof.status === 200 && proofBody.includes("Apex Commercial HVAC") && proof.headers.get("x-app-brand") === "RentaSweep", String(proof.status));
  check("Proof Card CSP allows inline script and Google Fonts", proofCsp.includes("script-src 'self' 'unsafe-inline'") && proofCsp.includes("https://fonts.googleapis.com") && proofCsp.includes("https://fonts.gstatic.com"), proofCsp);

  const ui = await request(env, "/ui.js");
  const css = await request(env, "/styles.css");
  check("legacy /ui.js and /styles.css remain served", ui.status === 200 && css.status === 200 && String(ui.headers.get("content-type")).includes("javascript") && String(css.headers.get("content-type")).includes("css"), JSON.stringify({ ui: ui.status, css: css.status }));

  const missing = await request(env, "/definitely-missing-public-route");
  const missingBody = await missing.text();
  check("unknown public route still returns branded 404", missing.status === 404 && missingBody.includes("404") && missingBody.toLowerCase().includes("rentasweep") && Boolean(missing.headers.get("content-security-policy")), String(missing.status));

  const offline = join(publicDir, "offline.html");
  check("offline fallback asset exists", existsSync(offline));

  // Clean public routes and Worker-owned paths must resolve through the Worker.
  const cleanPages = ["/login", "/signup", "/verify", "/device", "/logout", "/docs", "/changelog", "/status", "/privacy", "/terms", "/offline"];
  let cleanOk = true;
  const cleanDetail = [];
  for (const p of cleanPages) {
    const r = await request(env, p);
    if (r.status !== 200 || !String(r.headers.get("content-type")).includes("text/html") || !r.headers.get("content-security-policy")) {
      cleanOk = false;
      cleanDetail.push(p + ":" + r.status);
    }
    await r.text();
  }
  check("all clean public pages return 200 HTML with CSP", cleanOk, cleanDetail.join(", "));

  const robots = await request(env, "/robots.txt");
  const robotsBody = await robots.text();
  check("Worker serves /robots.txt (not the Cloudflare static default)", robots.status === 200 && robotsBody.includes("Disallow: /workspace") && robotsBody.includes("Sitemap:"), robotsBody.slice(0, 80));
  const sitemap = await request(env, "/sitemap.xml");
  const sitemapBody = await sitemap.text();
  check("Worker serves /sitemap.xml", sitemap.status === 200 && sitemapBody.includes("<urlset"), String(sitemap.status));
  const installSh = await request(env, "/install.sh");
  const installBody = await installSh.text();
  check("Worker serves /install.sh", installSh.status === 200 && installBody.length > 50, String(installSh.status));
  const appRedirect = await request(env, "/app");
  check("/app redirects to /workspace", appRedirect.status === 301 && String(appRedirect.headers.get("location") || "").endsWith("/workspace"), String(appRedirect.status));

  // Legacy UI wiring after the BE-20/BE-21 contract change.
  check("legacy invite UI no longer asks for otp_code or magic_url", !workspaceHtml.includes("otp_code") && !workspaceHtml.includes("magic_url") && workspaceHtml.includes("Invitation email sent to"), "workspace.html");
  check("signup upgrade form creates the session before requesting an upgrade", pageHtml["/signup"].includes("/api/auth/signup") && pageHtml["/signup"].includes("/api/upgrades/request") && pageHtml["/signup"].includes("already has an account"), "signup.html");
  check("signup page keeps the paid upgrade step after regeneration", pageHtml["/signup"].includes("RS.paymentRails") && pageHtml["/signup"].includes("referral_code") && pageHtml["/signup"].includes("AGENCY"), "signup.html");
}

if (process.exitCode) {
  console.error("frontend integration tests FAILED");
} else {
  console.log("\nfrontend integration tests passed: " + passed);
}
