// Canonical frontend integration test: the React public site and workspace are
// served from the site root and /workspace/*, the legacy frontend is removed,
// and owner/API routes are unchanged.
//
//   node tests/test_frontend_integration.mjs

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import worker, { __test } from "../cloudflare_app/src/worker.js";
import { hqHtml } from "../cloudflare_app/src/html_assets.js";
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

const siteHtmlPath = join(publicDir, "index.html");
const shellHtmlPath = join(publicDir, "workspace", "index.html");
check("canonical Vite build output exists", existsSync(siteHtmlPath) && existsSync(shellHtmlPath), siteHtmlPath);

if (existsSync(siteHtmlPath) && existsSync(shellHtmlPath)) {
  const siteHtml = readFileSync(siteHtmlPath, "utf8");
  const shellHtml = readFileSync(shellHtmlPath, "utf8");
  const hashedMatch = siteHtml.match(/\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{6,}\.(?:js|css)/);
  check("public build references hashed root assets", Boolean(hashedMatch) && !siteHtml.includes("/next/"), siteHtml.slice(0, 240));
  check("public build keeps canonical, robots and OG metadata", siteHtml.includes('rel="canonical" href="/"') && siteHtml.includes('name="robots" content="index,follow"') && siteHtml.includes('property="og:image" content="/og-card.png"'));
  check("workspace build references hashed root assets", shellHtml.includes("/assets/") && shellHtml.includes('name="robots" content="noindex"') && !shellHtml.includes("/next/"), shellHtml.slice(0, 240));

  // The Worker writes per-page title, description, canonical and share tags into
  // the head of the single public shell. The body and its scripts stay identical.
  const sameShell = (body, shell) => body.slice(body.indexOf("<body")) === shell.slice(shell.indexOf("<body"));
  const home = await request(env, "/");
  const homeBody = await home.text();
  check("canonical public site is served at /", home.status === 200 && sameShell(homeBody, siteHtml) && homeBody.includes("<title>RentaSweep | Website audit and lead workspace</title>") && homeBody.includes('<link rel="canonical" href="' + HOST + '/"') && homeBody.includes('<meta property="og:url" content="' + HOST + '/"'), String(home.status));
  check("canonical public HTML has security headers", home.headers.get("content-security-policy") && home.headers.get("x-content-type-options") === "nosniff" && home.headers.get("x-frame-options") === "DENY" && home.headers.get("referrer-policy") === "no-referrer" && home.headers.get("cache-control") === "no-cache", JSON.stringify({ csp: Boolean(home.headers.get("content-security-policy")), cache: home.headers.get("cache-control") }));

  if (hashedMatch) {
    const asset = await request(env, hashedMatch[0]);
    const assetBody = await asset.text();
    check("hashed Vite asset loads from ASSETS", asset.status === 200 && assetBody.length > 20 && /javascript|css/.test(String(asset.headers.get("content-type"))), String(asset.status));
    check("hashed asset is immutable-cached", asset.headers.get("cache-control") === "public, max-age=31536000, immutable", String(asset.headers.get("cache-control")));
  }

  // Real-path public routes all serve the same React entry.
  const publicPaths = ["/index.html", "/product", "/how-it-works", "/pricing", "/login", "/signup", "/verify", "/device", "/logout", "/docs", "/changelog", "/status", "/privacy", "/terms", "/refund", "/cookies", "/500", "/workspace/device"];
  let publicOk = true;
  const publicDetail = [];
  for (const p of publicPaths) {
    const r = await request(env, p);
    const body = await r.text();
    if (r.status !== 200 || !sameShell(body, siteHtml) || r.headers.get("cache-control") !== "no-cache" || !r.headers.get("content-security-policy")) {
      publicOk = false;
      publicDetail.push(p + ":" + r.status);
    }
  }
  check("all canonical public routes serve the React site shell with CSP", publicOk, publicDetail.join(", "));
  const pricingPage = await request(env, "/pricing");
  const pricingBody = await pricingPage.text();
  check("a public route gets its own title, description, canonical and share image", pricingBody.includes("<title>Pricing | RentaSweep</title>") && pricingBody.includes('<meta property="og:title" content="Pricing | RentaSweep"') && pricingBody.includes('<link rel="canonical" href="' + HOST + '/pricing"') && pricingBody.includes('<meta property="og:image" content="' + HOST + '/og-card.png"') && pricingBody.includes('<meta name="twitter:title" content="Pricing | RentaSweep"'), pricingBody.slice(0, 200));
  const loginPage = await request(env, "/login");
  const loginBody = await loginPage.text();
  check("auth routes are marked noindex", loginBody.includes('<meta name="robots" content="noindex,nofollow"') && loginBody.includes("<title>Log in | RentaSweep</title>"));

  // The legacy frontend and its compatibility redirects are removed. Retired
  // URLs get the branded 404, with no redirect to a second frontend.
  for (const p of ["/next", "/next/", "/next/workspace/leads", "/next/assets/whatever.js", "/login.html", "/workspace.html", "/docs.html", "/verify.html", "/app", "/app.html"]) {
    const r = await request(env, p);
    const body = await r.text();
    check("retired URL is a branded 404 with no redirect: " + p, r.status === 404 && !r.headers.get("location") && body.includes("404") && Boolean(r.headers.get("content-security-policy")), String(r.status) + " " + r.headers.get("location"));
  }

  // The built apps must be wired to the real API, not a placeholder. Vite
  // shares one API chunk between the site and workspace entries.
  const jsAssets = siteHtml.concat(shellHtml).match(/\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{6,}\.js/g) || [];
  const bundleSet = [...new Set(jsAssets)];
  const allJs = bundleSet.map((p) => {
    const file = join(publicDir, p.replace(/^\//, ""));
    return existsSync(file) ? readFileSync(file, "utf8") : "";
  }).join("\n");
  const missingEndpoints = [
    "/api/auth/me", "/api/auth/device/approve", "/api/auth/device/revoke", "/api/auth/profile",
    "/api/auth/request-code", "/api/auth/signup", "/api/auth/verify", "/api/auth/logout",
    "/api/leads", "/api/leads/status", "/api/leads/add-manual", "/api/leads/bulk", "/api/leads/delete",
    "/api/leads/pitch", "/api/leads/hunt-owner", "/api/leads/export", "/api/leads/push-webhook", "/api/leads/test-webhook",
    "/api/dnc", "/api/agency/profile", "/api/branches/mint", "/api/branches/summary", "/api/referrals",
    "/api/upgrades/request", "/api/upgrades/mine", "/api/sandbox", "/api/config", "/api/health",
    "/api/providers", "/api/discovery/jobs", "/api/leads/audit", "/api/audit-rules",
  ].filter((p) => !allJs.includes(p));
  check("built bundles call the real API endpoints", bundleSet.length >= 2 && missingEndpoints.length === 0, "js " + bundleSet.join(", ") + " missing " + missingEndpoints.join(","));
  check("no frontend bundle calls the removed branch invite endpoint", !allJs.includes("/api/branches/members"));
  check("no frontend bundle depends on the retired /next/ mount", !allJs.includes("/next/") && !allJs.includes("#/login") && !allJs.includes("#/docs"));
  check("workspace bundle carries Discovery save and Connections copy", ["Run discovery", "Save to workspace", "Supported modes", "Browser-provided provider keys", "/api/discovery/jobs", "/api/providers", "/api/leads/add-manual"].every((m) => allJs.includes(m)));
  check("workspace bundle wires the Pass 5 lead detail, re-audit and rules endpoints", ["/api/leads/audit", "/api/audit-rules", "/api/leads/"].every((m) => allJs.includes(m)));
  check("site bundle carries the new product pages", ["How it works", "Pricing", "WhatsApp"].every((m) => allJs.toLowerCase().includes(m.toLowerCase())));
  for (const asset of ["logo-mark.svg", "logo-mark-light.svg", "logo-mark-mono.svg", "logo-lockup.svg", "logo-lockup-light.svg", "og-card.svg"]) {
    const r = await request(env, "/" + asset);
    check("brand SVG asset is served: " + asset, r.status === 200 && String(r.headers.get("content-type")).includes("image/svg+xml"), String(r.status));
  }

  // /workspace and every workspace client route serve the React workspace shell.
  for (const tabPath of ["/workspace", "/workspace/overview", "/workspace/discovery", "/workspace/leads", "/workspace/audits", "/workspace/proof-cards", "/workspace/billing", "/workspace/settings", "/workspace/tools", "/workspace/connections", "/workspace/agency", "/workspace/account", "/workspace/leads/123"]) {
    const route = await request(env, tabPath);
    const routeBody = await route.text();
    check("/workspace shell serves: " + tabPath, route.status === 200 && routeBody === shellHtml && Boolean(route.headers.get("content-security-policy")) && route.headers.get("cache-control") === "no-store", String(route.status));
  }

  // /workspace/device keeps the CLI deep link and uses the public device screen.
  const deviceRoute = await request(env, "/workspace/device?code=RS-1234");
  const deviceBody = await deviceRoute.text();
  check("/workspace/device keeps the device deep link on the React site", deviceRoute.status === 200 && sameShell(deviceBody, siteHtml) && deviceRoute.headers.get("cache-control") === "no-cache", String(deviceRoute.status));
}

// The legacy frontend is removed from the delivered product. Only the React
// shells plus Worker-served hq.html, 404.html and shared assets remain.
{
  check("legacy_frontend directory is absent from the source tree", !existsSync(join(root, "legacy_frontend")));
  const htmlFiles = readdirSync(publicDir).filter((f) => f.endsWith(".html")).sort();
  check("active public HTML is only index.html, workspace/index.html, hq.html, 404.html and offline.html", JSON.stringify(htmlFiles) === JSON.stringify(["404.html", "hq.html", "index.html", "offline.html"]) && existsSync(join(publicDir, "workspace", "index.html")), htmlFiles.join(","));
  const retired = ["index.html", "workspace.html", "login.html", "signup.html", "verify.html", "device.html", "docs.html", "status.html", "privacy.html", "terms.html", "changelog.html", "lists.js"].filter((f) => f !== "index.html" && existsSync(join(publicDir, f)));
  check("obsolete legacy pages and lists.js are absent from public", retired.length === 0, retired.join(","));
}

// Preserved Worker routes.
{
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
  check("/hq stays available to the OWNER session", hqOwner.status === 200 && hqOwnerBody === hqHtml && hqOwnerBody.toLowerCase().includes("owner"), String(hqOwner.status));
  check("/hq owner HTML has CSP", Boolean(hqOwner.headers.get("content-security-policy")) && hqOwner.headers.get("cache-control") === "no-store", String(hqOwner.headers.get("cache-control")));
  check("owner HQ page keeps admin controls and no client secret", hqHtml.includes("feature_overrides") && hqHtml.includes("/api/admin/unlock") && !hqHtml.includes("x-admin-secret"));
  check("owner HQ page has Jobs, Rules and Diagnostics tabs with the brand mark", ["Jobs", "Rules", "Diagnostics", "function jobs", "function rules", "function diag", "/logo-mark.svg"].every((m) => hqHtml.includes(m)));

  const proof = await request({ ...env, DEMO_PROOF_CARD_ENABLED: "true" }, "/p/seedpf78014");
  const proofBody = await proof.text();
  const proofCsp = String(proof.headers.get("content-security-policy") || "");
  check("Worker-rendered Proof Card still works", proof.status === 200 && proofBody.includes("Apex Commercial HVAC") && proof.headers.get("x-app-brand") === "RentaSweep", String(proof.status));
  check("Proof Card CSP allows inline script and Google Fonts", proofCsp.includes("script-src 'self' 'unsafe-inline'") && proofCsp.includes("https://fonts.googleapis.com") && proofCsp.includes("https://fonts.gstatic.com"), proofCsp);

  const ui = await request(env, "/ui.js");
  const css = await request(env, "/styles.css");
  const lists = await request(env, "/lists.js");
  const sw = await request(env, "/sw.js");
  check("shared assets needed by /hq, 404 and the service worker remain served", ui.status === 200 && css.status === 200 && sw.status === 200 && String(ui.headers.get("content-type")).includes("javascript") && String(css.headers.get("content-type")).includes("css"), JSON.stringify({ ui: ui.status, css: css.status, sw: sw.status }));
  check("retired lists.js is not served", lists.status === 404, String(lists.status));

  const missing = await request(env, "/definitely-missing-public-route");
  const missingBody = await missing.text();
  check("unknown public route still returns branded 404", missing.status === 404 && missingBody.includes("404") && missingBody.toLowerCase().includes("rentasweep") && Boolean(missing.headers.get("content-security-policy")), String(missing.status));

  const offline = join(publicDir, "offline.html");
  const offlineRes = await request(env, "/offline");
  const offlineBody = await offlineRes.text();
  check("offline fallback is self-contained, carries the current support Gmail and works from cache", existsSync(offline) && offlineRes.status === 200 && offlineBody.includes("You are offline") && offlineBody.includes("rentasweep.app@gmail.com") && !offlineBody.includes("support@rentasweep") && !offlineBody.includes("/assets/") && Boolean(offlineRes.headers.get("content-security-policy")));

  const robots = await request(env, "/robots.txt");
  const robotsBody = await robots.text();
  check("Worker serves /robots.txt (not the Cloudflare static default)", robots.status === 200 && robotsBody.includes("Disallow: /workspace") && robotsBody.includes("Sitemap:"), robotsBody.slice(0, 80));
  const sitemap = await request(env, "/sitemap.xml");
  const sitemapBody = await sitemap.text();
  check("Worker serves /sitemap.xml", sitemap.status === 200 && sitemapBody.includes("<urlset"), String(sitemap.status));
  check("sitemap lists the refund and cookie pages", sitemapBody.includes("/refund</loc>") && sitemapBody.includes("/cookies</loc>"), sitemapBody.slice(0, 200));
  const siteJs = readdirSync(join(publicDir, "assets")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(publicDir, "assets", f), "utf8")).join("\n");
  check("built public bundle contains the refund and cookie pages with the current support Gmail", siteJs.includes("Refund policy") && siteJs.includes("Cookie policy") && siteJs.includes("rs_admin_session") && siteJs.includes("rs_theme") && siteJs.includes("rentasweep.app@gmail.com") && !siteJs.includes("support@rentasweep.com"), siteJs.length + " chars");
  const installSh = await request(env, "/install.sh");
  const installBody = await installSh.text();
  check("Worker serves /install.sh", installSh.status === 200 && installBody.length > 50, String(installSh.status));
}

// Deployment configuration must send every canonical route through the Worker.
{
  for (const file of ["wrangler.toml", "wrangler.staging.toml"]) {
    const toml = readFileSync(join(root, "cloudflare_app", file), "utf8");
    const line = (toml.match(/run_worker_first = \[[^\n]+\]/) || [""])[0];
    const required = ["\"/\"", "\"/product\"", "\"/how-it-works\"", "\"/pricing\"", "\"/login\"", "\"/signup\"", "\"/verify\"", "\"/docs\"", "\"/workspace\"", "\"/workspace/*\"", "\"/assets/*\"", "\"/hq\""];
    check(file + " routes canonical pages and assets through the Worker", required.every((r) => line.includes(r)), line.slice(0, 160));
    check(file + " no longer defines NEW_FRONTEND_ENABLED", !toml.includes("NEW_FRONTEND_ENABLED"));
    check(file + " no longer routes retired /next or /app paths to the Worker", !line.includes('"/next') && !line.includes('"/app'));
  }
}

if (process.exitCode) {
  console.error("frontend integration tests FAILED");
} else {
  console.log("\nfrontend integration tests passed: " + passed);
}
