-- RentaScout by RENTAGONE v7.1 - Cloudflare D1 schema
-- Every table is indexed for the hot read paths so a single API invocation stays
-- well inside the D1 free plan: 5M rows read per day, 100k rows written per day,
-- and at most 50 queries per invocation.
--
-- Apply with:
--   wrangler d1 execute rentascout --remote --file=./schema.sql

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  plan TEXT NOT NULL DEFAULT 'FREE',
  license_key TEXT UNIQUE,
  allowed_countries TEXT DEFAULT '',
  daily_used INTEGER NOT NULL DEFAULT 0,
  daily_reset_at TEXT,
  monthly_used INTEGER NOT NULL DEFAULT 0,
  monthly_reset_at TEXT,
  referral_code TEXT UNIQUE,
  referred_by TEXT,
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_license ON users(license_key);
CREATE INDEX IF NOT EXISTS idx_users_plan ON users(plan);
CREATE INDEX IF NOT EXISTS idx_users_referral ON users(referral_code);

CREATE TABLE IF NOT EXISTS devices (
  device_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  device_name TEXT,
  trial_claimed INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id);
CREATE INDEX IF NOT EXISTS idx_devices_seen ON devices(last_seen_at);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  place_hash TEXT NOT NULL,
  track TEXT,
  tier TEXT,
  capability_tier TEXT,
  business_name TEXT,
  phone TEXT,
  email TEXT,
  zone TEXT,
  country TEXT,
  friction_score INTEGER DEFAULT 0,
  leak_summary TEXT,
  status TEXT DEFAULT 'LOCKED',
  payload_json TEXT,
  synced_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE (user_id, place_hash)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_user_place ON leads(user_id, place_hash);
CREATE INDEX IF NOT EXISTS idx_leads_user_track ON leads(user_id, track);
CREATE INDEX IF NOT EXISTS idx_leads_user_zone ON leads(user_id, zone);
CREATE INDEX IF NOT EXISTS idx_leads_user_synced ON leads(user_id, synced_at);
CREATE INDEX IF NOT EXISTS idx_leads_user_score ON leads(user_id, friction_score);

CREATE TABLE IF NOT EXISTS country_packs (
  slug TEXT PRIMARY KEY,
  name TEXT,
  currency TEXT,
  dial_code TEXT,
  pack_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_packs_name ON country_packs(name);
CREATE INDEX IF NOT EXISTS idx_packs_updated ON country_packs(updated_at);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  provider TEXT NOT NULL,
  trx_id TEXT NOT NULL,
  amount TEXT,
  plan_requested TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_trx ON payments(provider, trx_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  nonce TEXT PRIMARY KEY,
  user_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  kind TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_kind ON events(kind, created_at);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT
);
