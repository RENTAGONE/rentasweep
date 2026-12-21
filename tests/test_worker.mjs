// Offline tests for the Cloudflare Worker logic.
//
//   node tests/test_worker.mjs
//
// Imports the Worker's __test surface directly. No bindings, no D1, no network.
// The HMAC parity check compares the JavaScript canonical JSON and signature
// against a Python hmac-sha256 reference, so the thin client and the Worker can
// never drift apart on the signature format.

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { __test } from "../cloudflare_app/src/worker.js";

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log("ok " + name);
}

check("redaction strips identity and buckets followers", () => {
  const lead = {
    name: "Smile Dental",
    phone: "+880 1712-345678",
    email: "hello@smile.example",
    fb_url: "https://facebook.com/smiledental",
    instagram_url: "https://instagram.com/smiledental",
    address: "House 12 Road 7 Banani",
    website: "https://smile.example",
    site_url: "https://smile.example",
    place_id: "ChIJ123",
    followers: 12400,
    views: 88000,
    leak_count: 3,
    track: "Track C",
    zone: "Banani",
    capability_tier: "High-Ticket Specialist",
    god: true,
  };
  const clean = __test.redactLead(lead);
  for (const field of ["name", "phone", "email", "fb_url", "instagram_url", "address", "website", "site_url", "place_id"]) {
    assert.equal(clean[field], "", field);
  }
  assert.equal(clean.locked, true);
  assert.equal(clean.followers, undefined);
  assert.equal(clean.follower_bucket, "12K+ Followers");
  assert.match(clean.teaser, /^\[LOCKED GOD-TIER\] High-Ticket Specialist in Banani \| 12K\+ Followers \| 3 Verified Conversion Leaks$/);
  const single = __test.teaserFor({ ...lead, name: "x", leak_count: 1 });
  assert.ok(!/Leaks/.test(single), "single leak stays singular: " + single);
  const hidden = __test.teaserFor({ ...lead, leak_count: 2 });
  assert.ok(/2 Verified Conversion Leaks/.test(hidden), "two leaks stay plural");
});

check("follower buckets never expose the raw count", () => {
  assert.equal(__test.followerBucket(999), "Under 1K Followers");
  assert.equal(__test.followerBucket(1500), "1K+ Followers");
  assert.equal(__test.followerBucket(12400), "12K+ Followers");
  assert.equal(__test.followerBucket(2400000), "2M+ Followers");
  assert.equal(__test.followerBucket(0), "Follower count hidden");
});

check("friction score is factual and caps at 100", () => {
  assert.equal(__test.frictionScore({ site_url: "" }), 100);
  assert.equal(
    __test.frictionScore({
      site_url: "https://ok.example",
      ssl_ok: true,
      mobile_ready: true,
      site_load_seconds: 1.1,
      conversion_path: "form,booking",
      missing_ai_schema: false,
      ad_pixels: [],
    }),
    0
  );
  const worst = {
    site_url: "http://bad.example",
    ssl_ok: false,
    mobile_ready: false,
    site_load_seconds: 9,
    conversion_path: "none",
    missing_ai_schema: true,
    ad_pixels: ["Meta Pixel"],
    local_alpha: { reviews: 500 },
    reviews: 5,
  };
  assert.equal(__test.frictionScore(worst), 100);
  assert.equal(__test.defectList(worst).length, 7);
});

check("scored lead never contains an invented revenue figure", () => {
  const scored = __test.scoreLead({ name: "Clinic", track: "Track A", rating: 4.5, reviews: 30, site_url: "" });
  assert.equal(scored.est_monthly_leak, undefined);
  assert.equal(scored.est_monthly_leak_text, undefined);
  assert.equal(typeof scored.friction_score, "number");
  assert.match(scored.leak_summary, /No website/);
  assert.ok(scored.score >= 0 && scored.score <= 100);
});

check("capability tier uses evidence", () => {
  assert.equal(__test.capabilityTier({ name: "Dhaka Dental Implant Studio" }), "High-Ticket Specialist");
  assert.equal(__test.capabilityTier({ name: "Smile Group", branch_count: 4 }), "Multi-Branch Chain");
});

check("canary coordinates move only the 5th decimal", () => {
  const moved = __test.canaryCoords("@23.79000,90.40000,15z", "device-abc");
  assert.match(moved, /@23\.79\d{3},90\.40\d{3},15z/);
  const again = __test.canaryCoords("@23.79000,90.40000,15z", "device-abc");
  assert.equal(moved, again);
  assert.notEqual(moved, "@23.79000,90.40000,15z");
});

check("quota rules match the pricing page", () => {
  const base = { daily_used: 0, monthly_used: 0, daily_reset_at: "", monthly_reset_at: "" };
  assert.equal(__test.quotaFor("FREE", base).limit, 15);
  assert.equal(__test.quotaFor("PRO", base).limit, 1500);
  assert.equal(__test.quotaFor("AGENCY", base).limit, -1);
  assert.equal(__test.quotaFor("OWNER", base).limit, -1);
  assert.equal(__test.normalPlan("pro"), "PRO");
  assert.equal(__test.normalPlan("nonsense"), "FREE");
});

check("HMAC canonical JSON matches Python hmac-sha256", async () => {
  const payload = {
    nonce: "abc123",
    timestamp: "2026-12-07T10:00:00Z",
    nested: { b: 2, a: 1 },
    list: [1, "two", true, null],
    requested_country: "dhaka_bd",
  };
  const canonical = __test.canonical(payload);
  // Reference value computed with Python:
  //   json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
  const expectedCanonical =
    '{"list":[1,"two",true,null],"nested":{"a":1,"b":2},"nonce":"abc123",'
    + '"requested_country":"dhaka_bd","timestamp":"2026-12-07T10:00:00Z"}';
  assert.equal(canonical, expectedCanonical);
  const secret = "unit-test-secret";
  const expected = createHmac("sha256", secret).update(expectedCanonical).digest("hex");
  const actual = await __test.hmacHex(secret, canonical);
  assert.equal(actual, expected);
});

check("request signature excludes the signature field", () => {
  const body = { email: "a@b.c", nonce: "n1", signature: "abc" };
  const unsigned = __test.unsignedBody(body);
  assert.equal(unsigned.signature, undefined);
  assert.equal(unsigned.email, "a@b.c");
  assert.equal(unsigned.nonce, "n1");
  assert.equal(body.signature, "abc");
});

check("CSV export neutralizes formula cells and keeps phone numbers", () => {
  assert.equal(__test.csvCell("=1+1"), "'=1+1");
  assert.equal(__test.csvCell("-2+3"), "'-2+3");
  assert.equal(__test.csvCell("@SUM(A1:A2)"), "'@SUM(A1:A2)");
  assert.equal(__test.csvCell("+1+1"), "'+1+1");
  assert.equal(__test.csvCell("+880 1712-345678"), "+880 1712-345678");
  assert.equal(__test.csvCell("+1 (555) 123-4567"), "+1 (555) 123-4567");
  assert.equal(__test.csvCell("normal value"), "normal value");
});

console.log("");
console.log("worker tests passed: " + passed);
