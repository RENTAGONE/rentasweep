// Regression fixtures for the Pass 4 auditExternal HTML fix.
//
// auditExternal used to return html: "" because the fetched HTML was declared
// inside a try block. These tests use representative HTML and assert that the
// returned HTML drives the real findings, scores and evidence codes.
//
//   node tests/test_html_audit.mjs

import { __test } from "../cloudflare_app/src/worker.js";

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

const goodHtml = `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Smile Dental</title>
<script type="application/ld+json">{"@type":"LocalBusiness","name":"Smile Dental"}</script>
</head><body>
<h1>Smile Dental</h1>
<form action="/contact"><input name="name"><button>Send</button></form>
<a href="tel:+8801712345678">Call us</a>
<a href="mailto:hello@smile.example">Email</a>
<a href="https://wa.me/8801712345678">WhatsApp</a>
<a href="/contact">Contact page</a>
</body></html>`;

const frictionHtml = `<!doctype html><html><head>
<title>Old Fancy Clinic</title>
<script async src="https://connect.facebook.net/en_US/fbevents.js"></script>
</head><body>
<footer>&copy; 2019-2021 Old Fancy Clinic</footer>
<a href="#">Learn more</a>
<img src="http://oldfancy.example/banner.png">
</body></html>`;

async function withFetch(mockFetch, fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
}

// ---------------------------------------------------------------- representative good site
{
  const calls = [];
  const mock = async (target, init = {}) => {
    calls.push({ url: String(target), method: init.method || "GET" });
    if ((init.method || "GET") === "HEAD") return new Response("", { status: 200 });
    return new Response(goodHtml, { status: 200, headers: { "content-type": "text/html" } });
  };
  const result = await withFetch(mock, () => __test.auditExternal("https://goodclinic.example/"));
  const facts = result.facts;
  check("auditExternal returns the fetched HTML (Pass 4 block-scope fix)", typeof result.html === "string" && result.html.includes("Smile Dental") && result.html.includes("LocalBusiness"), String(result.html && result.html.length));
  check("good fixture detects viewport, schema, conversion path and channels", facts.fetched === true && facts.mobile_ready === true && facts.missing_ai_schema === false && facts.schema_types.includes("LocalBusiness") && facts.conversion_path.includes("form") && facts.conversion_path.includes("tel") && facts.channel_links.call && facts.channel_links.email && facts.channel_links.whatsapp, JSON.stringify({ path: facts.conversion_path, links: facts.channel_links, schema: facts.schema_types }));
  check("good fixture has no stale copyright, dead CTA or dead links", facts.stale_copyright === false && facts.dead_cta === false && Array.isArray(facts.dead_links) && facts.dead_links.length === 0, JSON.stringify(facts.dead_links));
  const scored = __test.scoreLead({ ...facts, site_url: "https://goodclinic.example/", name: "Smile Dental", niche: "dentist" });
  check("good fixture scores 0 friction with no defect codes", scored.friction_score === 0 && __test.defectList(scored).length === 0 && scored.leak_summary.includes("No verifiable conversion friction"), JSON.stringify({ score: scored.friction_score, summary: scored.leak_summary }));
  check("good fixture never probes non-http links", !calls.some((c) => /^(tel|mailto):/.test(c.url)), JSON.stringify(calls));
}

// ---------------------------------------------------------------- representative friction site
{
  const mock = async (target, init = {}) => {
    if ((init.method || "GET") === "HEAD") return new Response("", { status: 200 });
    return new Response(frictionHtml, { status: 200, headers: { "content-type": "text/html" } });
  };
  const result = await withFetch(mock, () => __test.auditExternal("https://oldfancy.example/"));
  const facts = result.facts;
  check("friction fixture detects missing viewport, schema, conversion and ad pixel", facts.fetched === true && facts.mobile_ready === false && facts.missing_ai_schema === true && facts.conversion_path === "none" && facts.ad_pixels.includes("Meta Pixel"), JSON.stringify({ mobile: facts.mobile_ready, path: facts.conversion_path, pixels: facts.ad_pixels }));
  check("friction fixture detects stale copyright, dead CTA and mixed content", facts.stale_copyright === true && facts.dead_cta === true && facts.mixed_content === true, JSON.stringify({ stale: facts.stale_copyright, deadCta: facts.dead_cta, mixed: facts.mixed_content }));
  const singleYearMock = async (target, init = {}) => new Response((init.method || "GET") === "HEAD" ? "" : "<html><body><footer>\u00a9 2020 Clinic</footer></body></html>", { status: 200, headers: { "content-type": "text/html" } });
  const singleYear = await withFetch(singleYearMock, () => __test.auditExternal("https://singlecopyright.example/"));
  check("single-year stale copyright is detected", singleYear.facts.stale_copyright === true && singleYear.facts.fetched === true, JSON.stringify(singleYear.facts));
  const scored = __test.scoreLead({ ...facts, site_url: "https://oldfancy.example/", name: "Old Fancy Clinic", niche: "clinic" });
  const codes = __test.defectList(scored).map((d) => d[0]);
  // 17 (viewport) + 22 (conversion) + 9 (schema) + 10 (wasted pixel) = 58
  check("friction fixture scores 58 with the canonical defect weights", scored.friction_score === 58 && codes.includes("no_mobile_viewport") && codes.includes("no_conversion_path") && codes.includes("no_local_schema") && codes.includes("wasted_ad_pixel") && codes.includes("insecure_http") === false, JSON.stringify({ score: scored.friction_score, codes }));
  check("friction fixture leak summary uses the real evidence", scored.leak_summary.includes("No mobile viewport") && scored.leak_summary.includes("No LocalBusiness JSON-LD") && scored.leak_summary.includes("Active pixels with no conversion path"), scored.leak_summary);
}

// ---------------------------------------------------------------- insecure HTTP and slow response
{
  const okHtml = '<html><head><meta name="viewport" content="width=device-width"><script type="application/ld+json">{"@type":"LocalBusiness"}</script></head><body><form></form><a href="tel:+15550100">Call</a></body></html>';
  const mock = async (target, init = {}) => new Response((init.method || "GET") === "HEAD" ? "" : okHtml, { status: 200, headers: { "content-type": "text/html" } });
  const result = await withFetch(mock, () => __test.auditExternal("http://plainclinic.example/"));
  const facts = result.facts;
  const scored = __test.scoreLead({ ...facts, site_url: "http://plainclinic.example/" });
  check("http fixture marks ssl_ok false and adds only insecure_http (20)", facts.fetched === true && facts.ssl_ok === false && scored.friction_score === 20 && __test.defectList(scored).map((d) => d[0]).join(",") === "insecure_http", JSON.stringify({ ssl: facts.ssl_ok, score: scored.friction_score, defects: __test.defectList(scored) }));

  const realNow = Date.now;
  let fake = realNow();
  Date.now = () => { fake += 4000; return fake; };
  try {
    const slow = await withFetch(mock, () => __test.auditExternal("https://slowclinic.example/"));
    const slowScored = __test.scoreLead({ ...slow.facts, site_url: "https://slowclinic.example/" });
    check("slow fixture adds slow_mobile (14)", slow.facts.load_seconds > 3.5 && __test.defectList(slowScored).map((d) => d[0]).includes("slow_mobile") && slowScored.friction_score === 14, JSON.stringify({ load: slow.facts.load_seconds, score: slowScored.friction_score }));
  } finally {
    Date.now = realNow;
  }
}

// ---------------------------------------------------------------- dead same-origin links, error status, SSRF guard
{
  const linkHtml = '<html><head><meta name="viewport" content="width=device-width"><script type="application/ld+json">{"@type":"LocalBusiness"}</script></head><body><form></form><a href="tel:+15550100">Call</a><a href="/missing-page">Missing</a></body></html>';
  const mock = async (target, init = {}) => {
    if ((init.method || "GET") === "HEAD") return new Response("", { status: 404 });
    return new Response(linkHtml, { status: 200, headers: { "content-type": "text/html" } });
  };
  const result = await withFetch(mock, () => __test.auditExternal("https://deadlink.example/"));
  check("dead same-origin link is reported with its exact URL and status", result.facts.dead_links.length === 1 && result.facts.dead_links[0].url === "https://deadlink.example/missing-page" && result.facts.dead_links[0].reason === "http_404", JSON.stringify(result.facts.dead_links));

  const errorMock = async () => new Response("", { status: 503 });
  const errored = await withFetch(errorMock, () => __test.auditExternal("https://errorclinic.example/"));
  check("HTTP 503 with no content is unreachable, not scored", errored.facts.fetched === false && errored.facts.http_status === 503 && errored.html === "", JSON.stringify(errored.facts));

  let called = false;
  const ssrfMock = async () => { called = true; return new Response(goodHtml, { status: 200 }); };
  const metadata = await withFetch(ssrfMock, () => __test.auditExternal("http://169.254.169.254/latest/meta-data"));
  const creds = await withFetch(ssrfMock, () => __test.auditExternal("https://user:pass@goodclinic.example/"));
  check("SSRF guard blocks metadata and credential URLs before fetch", String(metadata.facts.error || "").startsWith("SSRF_BLOCKED") && metadata.facts.fetched === false && String(creds.facts.error || "").startsWith("SSRF_BLOCKED") && creds.facts.fetched === false && called === false, JSON.stringify({ metadata: metadata.facts.error, creds: creds.facts.error, called }));
}

// ---------------------------------------------------------------- large page cap
{
  const filler = "x".repeat(260 * 1024);
  const bigHtml = '<html><head><meta name="viewport" content="width=device-width"><script type="application/ld+json">{"@type":"LocalBusiness"}</script></head><body><form></form><a href="tel:+15550100">Call</a><p>' + filler + '</p></body></html>';
  const mock = async (target, init = {}) => new Response((init.method || "GET") === "HEAD" ? "" : bigHtml, { status: 200, headers: { "content-type": "text/html" } });
  const result = await withFetch(mock, () => __test.auditExternal("https://bigclinic.example/"));
  check("large page keeps the signal within the HTML cap", result.facts.fetched === true && result.html.length < 200 * 1024 && result.facts.mobile_ready === true && result.facts.missing_ai_schema === false, JSON.stringify({ len: result.html.length, fetched: result.facts.fetched }));
}

console.log("\nhtml audit fixture tests passed: " + passed);
