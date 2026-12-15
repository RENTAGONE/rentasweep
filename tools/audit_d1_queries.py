"""Full-table-scan verifier for the hot D1 lookup paths.

Loads cloudflare_app/schema.sql into an in-memory SQLite database, then runs
EXPLAIN QUERY PLAN for every hot leads, dnc_list, branches and users lookup the
Worker performs. Any plan that scans a table without an index fails the run
with exit code 1, so a schema change cannot silently turn a free-tier lookup
into a full table scan.

Usage:
    python3 tools/audit_d1_queries.py
"""

import os
import sqlite3
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCHEMA_PATH = os.path.join(ROOT, "cloudflare_app", "schema.sql")

# Each entry is (label, sql, parameters). The SQL mirrors the statements in
# cloudflare_app/src/worker.js, with placeholders kept so SQLite plans the same
# shape as D1 does at runtime.
HOT_QUERIES = [
    # users lookups
    ("users by email", "SELECT * FROM users WHERE email = ?", ("a@b.test",)),
    ("users by license", "SELECT * FROM users WHERE license_key = ?", ("RG7-TEST",)),
    ("users by id", "SELECT * FROM users WHERE id = ?", (1,)),
    ("users by branch scope", "SELECT * FROM users WHERE branch_id = ?", (1,)),
    ("users by referral code", "SELECT * FROM users WHERE referral_code = ?", ("ref",)),
    ("users by plan aggregate", "SELECT plan, COUNT(*) FROM users GROUP BY plan", ()),
    # leads lookups
    ("leads by proof id", "SELECT * FROM leads WHERE proof_id = ?", ("pf_test",)),
    ("leads list by user branch pipeline",
     "SELECT id FROM leads WHERE user_id = ? AND branch_id = ? AND pipeline_status = ? "
     "ORDER BY friction_score DESC, synced_at DESC LIMIT 50 OFFSET 0", (1, 1, "New")),
    ("leads by user only",
     "SELECT id FROM leads WHERE user_id = ? ORDER BY friction_score DESC LIMIT 50", (1,)),
    ("leads by user and domain", "SELECT id FROM leads WHERE user_id = ? AND normalized_domain = ?", (1, "x.test")),
    ("leads by user and track", "SELECT id FROM leads WHERE user_id = ? AND track = ?", (1, "Track C")),
    ("leads territory rollup", "SELECT country, zone, COUNT(*) FROM leads WHERE user_id = ? GROUP BY country, zone", (1,)),
    ("leads by branch summary",
     "SELECT COUNT(*) AS leads, SUM(CASE WHEN pipeline_status = 'Pitched' THEN 1 ELSE 0 END) AS pitched, "
     "SUM(CASE WHEN pipeline_status = 'Closed' THEN deal_value ELSE 0 END) AS closed "
     "FROM leads WHERE branch_id = ?", (1,)),
    ("leads pitched today",
     "SELECT COUNT(*) FROM leads WHERE user_id = ? AND pipeline_status = 'Pitched' AND substr(pitched_at,1,10) = ?",
     (1, "2026-12-08")),
    ("leads pitched followups",
     "SELECT COUNT(*) FROM leads WHERE user_id = ? AND pipeline_status = 'Pitched' AND pitched_at IS NOT NULL AND pitched_at < ?",
     (1, "2026-12-05T00:00:00Z")),
    ("leads proof views today",
     "SELECT COUNT(*) FROM leads WHERE user_id = ? AND substr(last_viewed_at,1,10) = ?", (1, "2026-12-08")),
    ("leads prior scores", "SELECT place_hash, friction_score FROM leads WHERE user_id = ?", (1,)),
    # dnc_list lookups
    ("dnc set by user", "SELECT normalized_domain, phone FROM dnc_list WHERE user_id = ?", (1,)),
    ("dnc list recent", "SELECT id FROM dnc_list WHERE user_id = ? ORDER BY created_at DESC LIMIT 200", (1,)),
    ("dnc by user branch domain phone",
     "SELECT id FROM dnc_list WHERE user_id = ? AND branch_id = ? AND normalized_domain = ? AND phone = ?",
     (1, 1, "x.test", "8801712345678")),
    # branches lookups
    ("branches by owner", "SELECT * FROM branches WHERE owner_user_id = ? AND status = ?", (1, "active")),
    ("branches by status", "SELECT * FROM branches WHERE status = ?", ("active",)),
    ("branches by id", "SELECT * FROM branches WHERE id = ?", (1,)),
]


def is_unindexed(detail):
    """True when a plan row scans a table with no index at all."""
    text = str(detail or "").strip()
    upper = text.upper()
    if not upper.startswith("SCAN "):
        return False
    if "USING INDEX" in upper or "USING COVERING INDEX" in upper:
        return False
    if upper.startswith("SCAN CONSTANT ROW"):
        return False
    return True


def main():
    if not os.path.exists(SCHEMA_PATH):
        print("schema not found: " + SCHEMA_PATH)
        return 1
    connection = sqlite3.connect(":memory:")
    with open(SCHEMA_PATH, "r", encoding="utf-8") as handle:
        connection.executescript(handle.read())

    failures = []
    checked = 0
    for label, sql, params in HOT_QUERIES:
        plan = connection.execute("EXPLAIN QUERY PLAN " + sql, params).fetchall()
        checked += 1
        unindexed = [row[3] for row in plan if is_unindexed(row[3])]
        for detail in unindexed:
            failures.append(label + ": " + detail)
        status = "FAIL" if unindexed else "ok"
        print(status + "  " + label + "  [" + "; ".join(str(row[3]) for row in plan) + "]")

    connection.close()
    print("")
    print("Queries checked:", checked)
    print("Unindexed scans:", len(failures))
    for failure in failures:
        print(" - " + failure)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
