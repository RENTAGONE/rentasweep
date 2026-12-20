// Seed the isolated staging SQLite database with safe fixtures.
//
//   node tools/seed_staging.mjs [--db .staging/rentasweep-staging.sqlite]
//
// All fixture accounts use the reserved .invalid TLD. No real customer record
// or production OWNER account is touched. The script prints fixture identities
// only; it never prints secrets or generated tokens.

import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../tests/lib/d1_sqlite.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const schemaFile = join(root, "cloudflare_app", "schema.sql");

function arg(name, fallback) {
  const index = process.argv.indexOf("--" + name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const dbFile = resolve(root, arg("db", join(".staging", "rentasweep-staging.sqlite")));
mkdirSync(dirname(dbFile), { recursive: true });
for (const suffix of ["", "-shm", "-wal"]) {
  if (existsSync(dbFile + suffix)) rmSync(dbFile + suffix);
}

const db = openDatabase(dbFile);
db.exec(readFileSync(schemaFile, "utf8"));

const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const dayAgo = new Date(Date.now() - 86400000).toISOString().replace(/\.\d{3}Z$/, "Z");

const insertUser = db.prepare(
  "INSERT INTO users (email, name, plan, role, branch_id, max_devices, status, disabled, payout_hold, agency_name, agency_contact, booking_url, webhook_url, license_key, referral_code, created_at) " +
    "VALUES (?, ?, ?, ?, ?, 2, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
);

const users = [
  { email: "free@staging.rentasweep.invalid", name: "Staging Free", plan: "FREE", role: "member", branch: null, status: "active", disabled: 0, hold: 0, key: null, ref: "RS-REF-FR01" },
  { email: "pro@staging.rentasweep.invalid", name: "Staging Pro", plan: "PRO", role: "member", branch: null, status: "active", disabled: 0, hold: 0, key: "RG7-STAG-PRO1-0001", ref: "RS-REF-PR01" },
  { email: "agency@staging.rentasweep.invalid", name: "Staging Agency", plan: "AGENCY", role: "owner", branch: null, status: "active", disabled: 0, hold: 0, key: "RG7-STAG-AGCY-0001", ref: "RS-REF-AG01", agency: "Staging Growth Studio", contact: "+8801700000000", booking: "https://cal.example.invalid/agency", webhook: "" },
  { email: "owner@staging.rentasweep.invalid", name: "Staging Owner", plan: "OWNER", role: "owner", branch: null, status: "active", disabled: 0, hold: 0, key: "RG7-STAG-OWNR-0001", ref: "RS-REF-OW01" },
  { email: "member@staging.rentasweep.invalid", name: "Staging Branch Member", plan: "FREE", role: "rep", branch: 1, status: "active", disabled: 0, hold: 0, key: null, ref: "RS-REF-MB01" },
  { email: "suspended@staging.rentasweep.invalid", name: "Staging Suspended", plan: "PRO", role: "member", branch: null, status: "suspended", disabled: 1, hold: 0, key: "RG7-STAG-SUSP-0001", ref: "RS-REF-SU01" },
  { email: "hold@staging.rentasweep.invalid", name: "Staging On Hold", plan: "PRO", role: "member", branch: null, status: "hold", disabled: 0, hold: 1, key: "RG7-STAG-HOLD-0001", ref: "RS-REF-HO01" },
];

// The branch is created after the agency user so owner_user_id is valid.
let ids = {};
for (const u of users) {
  if (u.email === "member@staging.rentasweep.invalid") continue;
  const info = insertUser.run(
    u.email, u.name, u.plan, u.role, null, u.status, u.disabled, u.hold,
    u.agency || "", u.contact || "", u.booking || "", u.webhook || "", u.key, u.ref, now
  );
  ids[u.email] = Number(info.lastInsertRowid);
}
const agencyId = ids["agency@staging.rentasweep.invalid"];
const agencyBranch = Number(
  db.prepare(
    "INSERT INTO branches (owner_user_id, name, region_code, default_channels_json, monthly_lead_cap, branding_name, branding_contact, booking_url, commission_split_pct, status, created_at) VALUES (?, 'Staging Manila Branch', 'PH', ?, 100, 'Staging Growth Studio', '+639170000000', 'https://cal.example.invalid/agency', 20, 'active', ?)"
  ).run(agencyId, JSON.stringify(["messenger", "whatsapp", "email"]), now).lastInsertRowid
);
const ownerBranch = Number(
  db.prepare(
    "INSERT INTO branches (owner_user_id, name, region_code, default_channels_json, monthly_lead_cap, commission_split_pct, status, created_at) VALUES (?, 'Staging Owner Branch', 'BD', ?, 500, 10, 'active', ?)"
  ).run(ids["owner@staging.rentasweep.invalid"], JSON.stringify(["whatsapp", "call", "email"]), now).lastInsertRowid
);
const member = users.find((u) => u.email === "member@staging.rentasweep.invalid");
const memberInfo = insertUser.run(
  member.email, member.name, member.plan, member.role, agencyBranch, member.status, member.disabled, member.hold,
  "", "", "", "", member.key, member.ref, now
);
ids[member.email] = Number(memberInfo.lastInsertRowid);

// Minimal country pack fixture so signed sessions have a pack to return.
const dhakaPack = {
  slug: "dhaka_bd",
  name: "Dhaka, Bangladesh",
  country: "Bangladesh",
  country_code: "+880",
  currency: "BDT",
  zones: [{ number: 1, name: "Banani", tier: "Tier-1", coords: "@23.79000,90.40000,15z", coverage_priority: 1 }],
};
db.prepare(
  "INSERT INTO country_packs (slug, name, currency, dial_code, pack_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
).run("dhaka_bd", dhakaPack.name, "BDT", "+880", JSON.stringify(dhakaPack), now);

const leadStmt = db.prepare(
  "INSERT INTO leads (user_id, branch_id, place_hash, proof_id, business_name, niche, country, zone, track, is_god_tier, website, normalized_domain, phone, primary_channel, channels_json, email, rating, reviews_count, friction_score, defect_flags_json, score_breakdown_json, tier, capability_tier, leak_summary, status, payload_json, proof_views, last_viewed_at, pipeline_status, deal_value, deal_currency, synced_at) " +
    "VALUES (?, ?, ?, ?, ?, 'dental', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.6, 80, ?, ?, '{}', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
);
function seedLead(userEmail, opts) {
  const uid = ids[userEmail];
  leadStmt.run(
    uid,
    opts.branchId ?? null,
    opts.placeHash,
    opts.proofId,
    opts.businessName,
    opts.country || "Philippines",
    opts.zone || "Makati",
    opts.track || "Track B",
    opts.god ? 1 : 0,
    opts.website || "",
    opts.domain || "",
    opts.phone || "+639171000000",
    opts.channel || "messenger",
    JSON.stringify([opts.channel || "messenger"]),
    opts.email || "",
    opts.friction || 72,
    JSON.stringify(opts.defects || [{ code: "NO_CTA", label: "Missing call to action" }]),
    opts.tier || "Tier-1",
    "High-Ticket Specialist",
    opts.leak || "No click-to-call path found.",
    opts.status || "LOCKED",
    JSON.stringify({ business_name: opts.businessName, manual: false }),
    opts.proofViews || 0,
    opts.lastViewedAt || null,
    opts.pipeline || "New",
    opts.dealValue || 0,
    opts.currency || "",
    dayAgo
  );
}
seedLead("free@staging.rentasweep.invalid", { placeHash: "staging-free-locked", proofId: "pf_staging_free_locked", businessName: "Staging Locked God Lead", track: "Track C", god: true, status: "LOCKED", website: "https://locked.example.invalid", domain: "locked.example.invalid" });
seedLead("free@staging.rentasweep.invalid", { placeHash: "staging-free-open", proofId: "pf_staging_free_open", businessName: "Staging Open Lead", track: "Track A", status: "UNLOCKED", website: "https://open.example.invalid", domain: "open.example.invalid", friction: 48 });
seedLead("pro@staging.rentasweep.invalid", { placeHash: "staging-pro-lead", proofId: "pf_staging_pro", businessName: "Staging Pro Lead", track: "Track B", status: "UNLOCKED", website: "https://prolead.example.invalid", domain: "prolead.example.invalid", proofViews: 5, lastViewedAt: now, pipeline: "Pitched", dealValue: 1500, currency: "USD" });
seedLead("agency@staging.rentasweep.invalid", { placeHash: "staging-agency-branch-lead", proofId: "pf_staging_agency_branch", businessName: "Staging Agency Branch Lead", branchId: agencyBranch, status: "UNLOCKED", website: "https://agencylead.example.invalid", domain: "agencylead.example.invalid", proofViews: 12, lastViewedAt: now, pipeline: "Closed", dealValue: 2500, currency: "USD" });
seedLead("member@staging.rentasweep.invalid", { placeHash: "staging-member-lead", proofId: "pf_staging_member", businessName: "Staging Member Lead", branchId: agencyBranch, status: "UNLOCKED", website: "https://memberlead.example.invalid", domain: "memberlead.example.invalid" });
seedLead("owner@staging.rentasweep.invalid", { placeHash: "staging-owner-lead", proofId: "pf_staging_owner", businessName: "Staging Owner Lead", branchId: ownerBranch, status: "UNLOCKED", website: "https://ownerlead.example.invalid", domain: "ownerlead.example.invalid" });

// DNC records.
db.prepare("INSERT INTO dnc_list (user_id, branch_id, normalized_domain, phone, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)")
  .run(agencyId, agencyBranch, "donotcontact.example.invalid", "+639170000111", "asked on call", now);
db.prepare("INSERT INTO dnc_list (user_id, branch_id, normalized_domain, phone, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)")
  .run(ids["pro@staging.rentasweep.invalid"], null, "dnc-pro.example.invalid", "", "bulk", now);

// Upgrade and payment history.
db.prepare("INSERT INTO upgrade_requests (user_id, email, plan, requested_plan, contact_handle, note, transaction_id, method, status, created_at) VALUES (?, ?, 'PRO', 'PRO', 'staging-bkash', 'staging pending upgrade', 'STG-TRX-PENDING-001', 'bkash', 'PENDING', ?)")
  .run(ids["free@staging.rentasweep.invalid"], "free@staging.rentasweep.invalid", now);
db.prepare("INSERT INTO payments (user_id, provider, trx_id, amount, plan_requested, status, created_at, reviewed_at) VALUES (?, 'bkash_nagad', 'STG-TRX-PENDING-001', 'BDT 3000', 'PRO', 'PENDING', ?, NULL)")
  .run(ids["free@staging.rentasweep.invalid"], now);
db.prepare("INSERT INTO payments (user_id, provider, trx_id, amount, plan_requested, status, created_at, reviewed_at) VALUES (?, 'bkash_nagad', 'STG-TRX-APPROVED-001', 'BDT 3000', 'PRO', 'APPROVED', ?, ?)")
  .run(ids["pro@staging.rentasweep.invalid"], dayAgo, dayAgo);
db.prepare("INSERT INTO upgrade_requests (user_id, email, plan, requested_plan, transaction_id, method, status, created_at, reviewed_at) VALUES (?, ?, 'PRO', 'PRO', 'STG-TRX-APPROVED-001', 'bkash', 'APPROVED', ?, ?)")
  .run(ids["pro@staging.rentasweep.invalid"], "pro@staging.rentasweep.invalid", dayAgo, dayAgo);

// A referral credit row so /api/referrals has history.
db.prepare("INSERT INTO referrals (referrer_user_id, referred_user_id, credit_kind, credit_amount, created_at) VALUES (?, ?, 'unlocks', 50, ?)")
  .run(agencyId, ids["member@staging.rentasweep.invalid"], dayAgo);

console.log("staging fixtures seeded: " + dbFile);
for (const u of users) {
  const row = db.prepare("SELECT plan, role, branch_id, status, disabled, payout_hold FROM users WHERE email = ?").get(u.email);
  console.log(["  " + u.email, row.plan, row.role, "branch=" + (row.branch_id ?? "null"), row.status, "disabled=" + row.disabled, "hold=" + row.payout_hold].join(" | "));
}
console.log("  leads=" + db.prepare("SELECT COUNT(*) AS c FROM leads").get().c + " dnc=" + db.prepare("SELECT COUNT(*) AS c FROM dnc_list").get().c + " payments=" + db.prepare("SELECT COUNT(*) AS c FROM payments").get().c + " upgrades=" + db.prepare("SELECT COUNT(*) AS c FROM upgrade_requests").get().c);
