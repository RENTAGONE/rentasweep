-- RentaSweep by RENTAGONE v1.0.0 - Cloudflare D1 schema
-- Multi-tenant B2B SaaS: users, branches, scoped leads, DNC, jobs.
-- Every hot read path is indexed so one API invocation stays inside the D1
-- free plan: 5M rows read/day, 100k rows written/day, 50 queries/invocation.
--
-- Apply with:
--   wrangler d1 execute rentasweep --remote --file=./schema.sql
--
-- Safe migrations (ALTER TABLE ... ADD COLUMN) are applied once per isolate
-- cold start by the Worker so an existing D1 table upgrades in place.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  plan TEXT NOT NULL DEFAULT 'FREE',
  role TEXT NOT NULL DEFAULT 'member',
  branch_id INTEGER,
  max_devices INTEGER NOT NULL DEFAULT 2,
  token_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  agency_name TEXT DEFAULT '',
  agency_contact TEXT DEFAULT '',
  booking_url TEXT DEFAULT '',
  api_key_hash TEXT,
  webhook_url TEXT DEFAULT '',
  license_key TEXT UNIQUE,
  allowed_countries TEXT DEFAULT '',
  daily_used INTEGER NOT NULL DEFAULT 0,
  daily_reset_at TEXT,
  monthly_used INTEGER NOT NULL DEFAULT 0,
  monthly_reset_at TEXT,
  god_tier_used INTEGER NOT NULL DEFAULT 0,
  referral_code TEXT UNIQUE,
  referred_by TEXT,
  referral_credited INTEGER NOT NULL DEFAULT 0,
  referrals_count INTEGER NOT NULL DEFAULT 0,
  bonus_unlocks INTEGER NOT NULL DEFAULT 0,
  god_bonus INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
  custom_daily_limit INTEGER,
  custom_monthly_limit INTEGER,
  custom_god_limit INTEGER,
  feature_overrides_json TEXT DEFAULT '{}',
  payout_hold INTEGER NOT NULL DEFAULT 0,
  commission_pct REAL,
  admin_notes TEXT DEFAULT '',
  owner_password_hash TEXT,
  owner_totp_secret TEXT,
  owner_totp_enabled INTEGER NOT NULL DEFAULT 0,
  owner_totp_last_step INTEGER,
  owner_auth_updated_at TEXT,
  trial_ends_at TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_license ON users(license_key);
CREATE INDEX IF NOT EXISTS idx_users_plan ON users(plan);
CREATE INDEX IF NOT EXISTS idx_users_branch ON users(branch_id);
CREATE INDEX IF NOT EXISTS idx_users_referral ON users(referral_code);

CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  region_code TEXT DEFAULT '',
  default_channels_json TEXT DEFAULT '[]',
  monthly_lead_cap INTEGER NOT NULL DEFAULT 0,
  branding_name TEXT DEFAULT '',
  branding_contact TEXT DEFAULT '',
  booking_url TEXT DEFAULT '',
  commission_split_pct REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_branches_owner ON branches(owner_user_id, status);
CREATE INDEX IF NOT EXISTS idx_branches_status ON branches(status);

CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_hash TEXT UNIQUE,
  device_id TEXT,
  user_id INTEGER NOT NULL,
  device_name TEXT,
  trial_claimed INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_devices_user ON devices(user_id);
CREATE INDEX IF NOT EXISTS idx_devices_seen ON devices(last_seen_at);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  branch_id INTEGER,
  place_hash TEXT NOT NULL,
  proof_id TEXT,
  business_name TEXT,
  niche TEXT,
  country TEXT,
  zone TEXT,
  track TEXT,
  is_god_tier INTEGER NOT NULL DEFAULT 0,
  website TEXT,
  normalized_domain TEXT,
  phone TEXT,
  primary_channel TEXT DEFAULT 'none',
  channels_json TEXT DEFAULT '[]',
  email TEXT,
  social_url TEXT,
  rating REAL DEFAULT 0,
  reviews_count INTEGER DEFAULT 0,
  friction_score INTEGER DEFAULT 0,
  defect_flags_json TEXT DEFAULT '[]',
  score_breakdown_json TEXT DEFAULT '{}',
  ttfb_ms INTEGER DEFAULT 0,
  pipeline_status TEXT DEFAULT 'New',
  deal_value REAL DEFAULT 0,
  deal_currency TEXT DEFAULT '',
  pitched_at TEXT,
  notes TEXT,
  first_seen_at TEXT,
  last_audited_at TEXT,
  score_delta INTEGER DEFAULT 0,
  tier TEXT,
  capability_tier TEXT,
  leak_summary TEXT,
  status TEXT DEFAULT 'LOCKED',
  payload_json TEXT,
  proof_views INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TEXT,
  phone_type TEXT DEFAULT 'UNKNOWN',
  reception_number TEXT,
  secondary_phone TEXT,
  tech_stack TEXT DEFAULT '',
  outreach_url TEXT DEFAULT '',
  money_leak_summary TEXT DEFAULT '',
  benchmark_line TEXT DEFAULT '',
  place_id TEXT,
  hot_view INTEGER NOT NULL DEFAULT 0,
  next_followup_at TEXT,
  followup_step INTEGER NOT NULL DEFAULT 0,
  owner_name TEXT,
  owner_title TEXT,
  owner_confidence TEXT,
  owner_profiles_json TEXT DEFAULT '[]',
  tags_json TEXT DEFAULT '[]',
  audit_history_json TEXT DEFAULT '[]',
  proof_removed_at TEXT,
  proof_expires_at TEXT,
  synced_at TEXT NOT NULL,
  UNIQUE (user_id, place_hash)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_user_place ON leads(user_id, place_hash);
CREATE INDEX IF NOT EXISTS idx_leads_scope_domain ON leads(user_id, branch_id, normalized_domain);
CREATE INDEX IF NOT EXISTS idx_leads_pipeline ON leads(user_id, branch_id, pipeline_status, pitched_at);
CREATE INDEX IF NOT EXISTS idx_leads_territory ON leads(user_id, branch_id, country, zone);
CREATE INDEX IF NOT EXISTS idx_leads_proof ON leads(proof_id);
CREATE INDEX IF NOT EXISTS idx_leads_branch ON leads(branch_id);
CREATE INDEX IF NOT EXISTS idx_leads_user_track ON leads(user_id, track);
CREATE INDEX IF NOT EXISTS idx_leads_user_synced ON leads(user_id, synced_at);
CREATE INDEX IF NOT EXISTS idx_leads_user_status_friction ON leads(user_id, status, friction_score DESC);
CREATE INDEX IF NOT EXISTS idx_leads_branch_place ON leads(branch_id, place_id);
CREATE INDEX IF NOT EXISTS idx_leads_followup ON leads(user_id, pipeline_status, next_followup_at);
CREATE INDEX IF NOT EXISTS idx_leads_hot ON leads(user_id, hot_view);

CREATE TABLE IF NOT EXISTS dnc_list (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  branch_id INTEGER,
  normalized_domain TEXT,
  phone TEXT,
  reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dnc_scope ON dnc_list(user_id, branch_id, normalized_domain, phone);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  branch_id INTEGER,
  job_type TEXT NOT NULL,
  payload_json TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  result_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, created_at);

CREATE TABLE IF NOT EXISTS country_packs (
  slug TEXT PRIMARY KEY,
  name TEXT,
  currency TEXT,
  dial_code TEXT,
  pack_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  archived_at TEXT,
  archived_by TEXT,
  archive_reason TEXT DEFAULT ''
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
  kind TEXT,
  detail TEXT,
  actor TEXT,
  action TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_kind ON events(kind, created_at);
CREATE INDEX IF NOT EXISTS idx_events_user ON events(user_id, created_at);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  email TEXT,
  code_hash TEXT NOT NULL,
  magic_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_email ON auth_tokens(email);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens(expires_at);

CREATE TABLE IF NOT EXISTS device_codes (
  device_code TEXT PRIMARY KEY,
  code TEXT,
  user_code TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_name TEXT,
  user_id INTEGER,
  approved_user_id INTEGER,
  approved_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_codes_user_code ON device_codes(user_code);
CREATE INDEX IF NOT EXISTS idx_device_codes_expires ON device_codes(expires_at);

CREATE TABLE IF NOT EXISTS upgrade_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  email TEXT,
  plan TEXT NOT NULL,
  requested_plan TEXT,
  contact_handle TEXT,
  note TEXT,
  transaction_id TEXT,
  method TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  admin_note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_upgrade_requests_status ON upgrade_requests(status, created_at);

CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  referrer_user_id INTEGER NOT NULL,
  referred_user_id INTEGER NOT NULL UNIQUE,
  credit_kind TEXT NOT NULL DEFAULT 'unlocks',
  credit_amount INTEGER NOT NULL DEFAULT 50,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_user_id, created_at);

-- V1.4 usage ledger: one row per billable event, idempotent by key.
CREATE TABLE IF NOT EXISTS usage_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  branch_id INTEGER,
  event_type TEXT NOT NULL,
  meter TEXT NOT NULL DEFAULT 'accepted_unique_leads',
  quantity INTEGER NOT NULL DEFAULT 1,
  lead_id INTEGER,
  job_id INTEGER,
  idempotency_key TEXT,
  meta_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_ledger_idem ON usage_ledger(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_usage_ledger_user_time ON usage_ledger(user_id, meter, created_at);

-- V1.7 Phase 1 completion: saved locations, BYOK provider keys, taxonomy lifecycle.
CREATE TABLE IF NOT EXISTS saved_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  raw_input TEXT DEFAULT '',
  country_code TEXT DEFAULT '',
  lat REAL,
  lng REAL,
  radius_km REAL DEFAULT 0,
  source TEXT DEFAULT 'manual',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_locations_user ON saved_locations(user_id, created_at);

CREATE TABLE IF NOT EXISTS user_provider_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  key_cipher TEXT NOT NULL,
  key_mask TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, provider)
);

CREATE TABLE IF NOT EXISTS taxonomy_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  keywords_json TEXT DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'approved',
  version INTEGER NOT NULL DEFAULT 1,
  approved_version INTEGER,
  updated_by TEXT DEFAULT '',
  updated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS taxonomy_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_key TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT DEFAULT '',
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_taxonomy_revisions_key ON taxonomy_revisions(item_key, version DESC);

-- Scheduled discovery runs for paid plans (cron driven) and web-to-CLI handoffs.
CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT,
  plan_json TEXT NOT NULL,
  interval_minutes INTEGER NOT NULL DEFAULT 1440,
  status TEXT NOT NULL DEFAULT 'active',
  next_run_at TEXT NOT NULL,
  last_run_at TEXT,
  last_job_id INTEGER,
  last_status TEXT DEFAULT '',
  last_error TEXT DEFAULT '',
  runs_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due ON scheduled_jobs(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_user ON scheduled_jobs(user_id, created_at);

CREATE TABLE IF NOT EXISTS cli_handoffs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  job_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  device_hash TEXT,
  created_at TEXT NOT NULL,
  acknowledged_at TEXT,
  started_at TEXT,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cli_handoffs_user ON cli_handoffs(user_id, status, created_at);

CREATE TABLE IF NOT EXISTS search_knowledge (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT '',
  uses INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(kind, value, country_code)
);
CREATE INDEX IF NOT EXISTS idx_search_knowledge_kind ON search_knowledge(kind, uses DESC);
