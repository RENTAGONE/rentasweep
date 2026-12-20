// Local dev server for the RentaSweep portal.
//
//   node tools/dev_server.mjs [--port 8787] [--db dev.db] [--packs owner_data/country_packs.json]
//
// Runs the real Worker fetch handler against node:sqlite, which stands in for
// D1, and serves cloudflare_app/public as static files. This replaces
// `wrangler dev` for UI and API work: same code, no Cloudflare account.
// The secrets below are development placeholders and are refused in
// production, where wrangler secret supplies the real values.

import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../cloudflare_app/src/worker.js";
import { makeD1, openDatabase, seedPacks } from "../tests/lib/d1_sqlite.mjs";

// The Worker reads through the edge cache for pack payloads. Node has no such
// global, so back it with a small in-process map.
const cacheStore = new Map();
globalThis.caches = {
  default: {
    async match(request) {
      const hit = cacheStore.get(String(request.url));
      if (!hit) return undefined;
      return new Response(hit.body, { headers: { "content-type": hit.contentType } });
    },
    async put(request, response) {
      cacheStore.set(String(request.url), {
        body: await response.text(),
        contentType: response.headers.get("content-type") || "application/json",
      });
    },
    async delete(request) {
      return cacheStore.delete(String(request.url));
    },
  },
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(root, "cloudflare_app", "public");
const schemaFile = join(root, "cloudflare_app", "schema.sql");

function arg(name, fallback) {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const port = Number(arg("port", process.env.PORT || 8787));
const dbFile = arg("db", process.env.RENTASWEEP_DB || join(root, "dev.db"));
const packsFile = arg("packs", join(root, "owner_data", "country_packs.json"));

const db = openDatabase(dbFile);
db.exec(readFileSync(schemaFile, "utf8"));

if (existsSync(packsFile)) {
  const seeded = seedPacks(db, readFileSync(packsFile, "utf8"));
  console.log("seeded country packs: " + seeded);
} else {
  console.warn("no pack file at " + packsFile + ", session payloads will be empty");
}

const env = {
  DB: makeD1(db),
  LATEST_VERSION: "1.0.0",
  PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN || "",
  NEW_FRONTEND_ENABLED: process.env.NEW_FRONTEND_ENABLED || "false",
  ASSETS: {
    async fetch(input) {
      const request = new Request(input);
      const pathname = decodeURIComponent(new URL(request.url).pathname);
      const file = staticFile(pathname);
      if (!file) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
      const data = readFileSync(file);
      return new Response(data, { status: 200, headers: { "content-type": TYPES[extname(file)] || "application/octet-stream" } });
    },
  },
  SESSION_HMAC_SECRET: process.env.SESSION_HMAC_SECRET || "dev-session-secret-change-me",
  ADMIN_SECRET: process.env.ADMIN_SECRET || "dev-admin-secret",
  LS_WEBHOOK_SECRET: process.env.LS_WEBHOOK_SECRET || "dev-lemon-secret",
  DISCORD_WEBHOOK: "",
  CHECKOUT_URL: "",
  PAYMENT_INSTRUCTIONS: "Development mode. Submit any TRX ID to test approval.",
  DOWNLOAD_BASE: "https://github.com/RENTAGONE/rentasweep-releases/releases/latest/download",
  UPDATE_NOTICE: "",
  GATEWAY: "lemonsqueezy",
  PRICE_PRO: "$29/mo",
  PRICE_AGENCY: "$79/mo",
  PAYMENTS_ENABLED: "true",
  PUBLIC_SIGNUP_ENABLED: "true",
  EMAIL_AUTH_ENABLED: "false",
};

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

const WORKER_PATHS = new Set(["/install.sh", "/install.ps1", "/install.bat", "/api", "/workspace/device", "/hq", "/hq.html", "/admin", "/admin.html"]);

function isWorkerPath(pathname) {
  return pathname.startsWith("/api/") || pathname.startsWith("/p/") || pathname === "/api" || WORKER_PATHS.has(pathname) ||
    pathname === "/robots.txt" || pathname === "/sitemap.xml" || pathname === "/workspace" || pathname.startsWith("/workspace/") ||
    pathname === "/next" || pathname === "/next/";
}

const CLEAN_PAGES = {
  "/login": "/login.html", "/signup": "/signup.html", "/verify": "/verify.html",
  "/logout": "/logout.html", "/device": "/device.html", "/workspace": "/workspace.html",
  "/hq": "/hq.html", "/docs": "/docs.html", "/changelog": "/changelog.html",
  "/status": "/status.html", "/privacy": "/privacy.html", "/terms": "/terms.html",
  "/404": "/404.html", "/500": "/500.html", "/offline": "/offline.html",
};

function staticFile(pathname) {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/ , "");
  let target = pathname;
  if (pathname === "/") target = "/index.html";
  else if (CLEAN_PAGES[pathname]) target = CLEAN_PAGES[pathname];
  const resolved = join(publicDir, target === "/" ? "index.html" : target.replace(/^\//, ""));
  if (!resolved.startsWith(publicDir)) return null;
  if (existsSync(resolved) && statSync(resolved).isFile()) return resolved;
  return null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost:" + port);
  try {
    if (isWorkerPath(url.pathname)) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const request = new Request(url.toString(), {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
      });
      const response = await worker.fetch(request, env, { waitUntil() {} });
      // If worker returns 404 for clean routes that map to static files, fall back
      if (response.status === 404 && (url.pathname === "/" || url.pathname === "/workspace")) {
        const file = staticFile(url.pathname);
        if (file) {
          const data = readFileSync(file);
          res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-store", "content-length": data.length });
          res.end(data);
          return;
        }
      }
      // Keep every Set-Cookie header (logout clears two cookies). Object.fromEntries
      // collapses them, which made local staging keep the rs_session cookie.
      const outHeaders = Object.fromEntries(response.headers.entries());
      const setCookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
      if (setCookies.length > 0) outHeaders["set-cookie"] = setCookies;
      res.writeHead(response.status, outHeaders);
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }

    // Clean URL redirects
    if (url.pathname === "/app" || url.pathname === "/app.html") {
      res.writeHead(301, { location: "/workspace" });
      res.end();
      return;
    }
    if (url.pathname === "/admin" || url.pathname === "/admin.html") {
      res.writeHead(301, { location: "/hq" });
      res.end();
      return;
    }
    const file = staticFile(url.pathname);
    if (!file) {
      // Custom 404
      const notFoundFile = join(publicDir, "404.html");
      if (existsSync(notFoundFile)) {
        const data = readFileSync(notFoundFile);
        res.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-length": data.length });
        res.end(data);
        return;
      }
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found: " + url.pathname);
      return;
    }
    const data = readFileSync(file);
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
      "content-length": data.length,
    });
    res.end(data);
  } catch (error) {
    console.error("dev server error:", error && error.stack ? error.stack : error);
    res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    res.end("Dev server error: " + (error && error.message ? error.message : String(error)));
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log("RentaSweep dev server on http://localhost:" + port);
  console.log("database: " + dbFile);
  console.log("admin secret: " + env.ADMIN_SECRET);
  console.log("session secret: " + env.SESSION_HMAC_SECRET);
});