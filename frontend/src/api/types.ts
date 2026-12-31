// Typed API contracts. Derived from docs/API_CONTRACT.md and worker.js.
// Provenance: SOURCE-ONLY (no live environment was available to verify them).
// Every field is optional unless the contract guarantees it, because the UI
// must never invent a value for something the server did not send.

export type Plan = "FREE" | "PRO" | "AGENCY" | "OWNER";

export interface PaymentRail {
  name: string;
  account?: string;
  number?: string;
  configured?: boolean;
  note?: string;
  currency?: string;
  enabled?: boolean;
}

export interface PublicConfig {
  ok: boolean;
  brand?: string;
  latest_version?: string;
  support_email?: string;
  payment_instructions?: string;
  payment_rails?: PaymentRail[];
  payments_enabled?: boolean;
  email_auth_enabled?: boolean;
  maintenance_mode?: boolean;
  update_notice?: string;
  prices?: Record<string, string>;
  plans?: PlanCard[];
  features?: ConfigFeature[];
  feature_labels?: Record<string, string>;
  checkout_url?: string;
  feature_flags?: {
    PAYMENTS_ENABLED?: boolean;
    PUBLIC_SIGNUP_ENABLED?: boolean;
    EMAIL_AUTH_ENABLED?: boolean;
    HUNT_OWNER_AGENCY_ENABLED?: boolean;
  };
}

export interface PlanAllowance {
  amount?: number;
  window_hours?: number;
  per_day?: number | null;
  per_month?: number | null;
  unlimited?: boolean;
  text?: string;
  short?: string;
}

export interface PlanCard {
  id: string;
  name: string;
  price: string;
  price_usd?: number;
  interval?: string;
  audience?: string;
  allowance?: PlanAllowance;
  limits?: { daily_cap?: number; monthly_cap?: number; god_cap?: number; window_cap?: number; window_hours?: number; burst_cap?: number };
  features?: Record<string, boolean>;
  feature_states?: Record<string, string>;
}

export interface ConfigFeature {
  key: string;
  label: string;
  description?: string;
  tiers: Record<string, string>;
}

export interface OwnerAuthStatus {
  configured?: boolean;
  password_set?: boolean;
  totp_enabled?: boolean;
  updated_at?: string;
}

export interface DeviceStartResponse {
  ok: boolean;
  user_code?: string;
  device_id?: string;
  expires_at?: string;
  web_started?: boolean;
  device_code?: string;
}

export interface DevicePairStatusResponse {
  ok: boolean;
  status?: string;
  paired?: boolean;
  expires_at?: string;
}

export interface ScheduledJobRow {
  id: number;
  name?: string;
  interval_minutes: number;
  status: string;
  next_run_at?: string;
  last_run_at?: string | null;
  last_job_id?: number | null;
  last_status?: string;
  last_error?: string;
  runs_count?: number;
  created_at?: string;
}

export interface ScheduledJobsResponse {
  ok: boolean;
  eligible: boolean;
  plan?: string;
  schedules: ScheduledJobRow[];
}

export interface CliHandoffResponse {
  ok: boolean;
  handoff?: { id: number; job_id: number; status: string; expires_at?: string; cli_connected?: boolean };
  job?: DiscoveryJob;
  command?: string;
}

export interface DeviceInfo {
  device_hash?: string;
  device_id?: string;
  device_name?: string;
  last_seen_at?: string;
}

export interface MeCapabilities {
  plan?: string;
  quotas?: { limit?: number; remaining?: number; daily_used?: number; monthly_used?: number; daily_reset_at?: string; monthly_reset_at?: string };
  god_tier?: { limit?: number; used?: number };
  max_devices?: number;
  branch_management?: boolean;
  referral_cap?: number;
  features?: {
    export?: boolean;
    webhooks?: boolean;
    hunt_owner?: boolean;
    cli_sync?: boolean;
    proof_branding?: boolean;
    web_discovery?: boolean;
    cli_handoff?: boolean;
    audits?: boolean;
    proof_cards?: boolean;
    social_proof?: boolean;
    scheduled_runs?: boolean;
    branches?: boolean;
    lead_filters?: boolean;
    lead_sort?: boolean;
    referrals?: boolean;
    payments?: boolean;
  };
  feature_states?: Record<string, string>;
  tester?: boolean;
}

export interface Me {
  ok: boolean;
  email: string;
  plan?: string;
  trial_ends_at?: string | null;
  role?: string;
  status?: string;
  branch_id?: number | null;
  branch_info?: { id?: number; name?: string; region_code?: string } | null;
  quota_used?: number;
  quota_limit?: number;
  quota_reset_at?: string;
  god_tier_used?: number;
  god_tier_limit?: number;
  daily_stats?: { pitched_today?: number; replied_today?: number; demos_today?: number; followups_due?: number; proof_views_today?: number };
  agency_profile?: { agency_name?: string; agency_contact?: string; booking_url?: string; webhook_url?: string };
  capabilities?: MeCapabilities;
  devices?: DeviceInfo[];
  max_devices?: number;
  pending_upgrade_count?: number;
  feature_flags?: { PAYMENTS_ENABLED?: boolean; PUBLIC_SIGNUP_ENABLED?: boolean; EMAIL_AUTH_ENABLED?: boolean; HUNT_OWNER_AGENCY_ENABLED?: boolean };
  account?: { email?: string; name?: string; plan?: string; role?: string; status?: string };
  quota?: { plan?: string; limit?: number; remaining?: number; daily_used?: number; monthly_used?: number };
  preview_tier?: string | null;
  owner_auth?: OwnerAuthStatus;
}

export interface AuditFinding {
  rule_id?: string;
  name?: string;
  family?: string;
  niche?: string;
  severity?: string;
  confidence?: string;
  evidence?: string;
  remediation?: string;
  version?: string;
}

export interface SocialProfile {
  platform: string;
  url: string;
  source?: string;
  verification?: string;
  state?: string;
  observed_at?: string;
  activity?: { state?: string; note?: string; last_activity_at?: string | null; lookback_days?: number | null };
}

export interface AuditHistoryItem {
  at?: string;
  friction_score?: number;
  audit_status?: string;
  defect_codes?: string[];
  rules_version?: string;
}

export interface AuditRule {
  id: string;
  name: string;
  family: string;
  niche: string;
  severity: string;
  confidence: string;
  evidence?: string;
  remediation?: string;
  version?: string;
  code?: string;
}

export interface AuditRulesResponse {
  ok: boolean;
  version: string;
  industries: { id: string; label: string }[];
  rules: AuditRule[];
}

export interface MoneyLeak {
  code?: string;
  impact?: string | number;
  label?: string;
  title?: string;
  detail?: string;
  [key: string]: unknown;
}

export interface Lead {
  id: number;
  proof_id?: string;
  track?: string;
  tier?: string;
  business_name?: string;
  niche?: string;
  phone?: string;
  email?: string;
  zone?: string;
  country?: string;
  primary_channel?: string;
  website?: string;
  normalized_domain?: string;
  social_url?: string;
  rating?: number;
  reviews_count?: number;
  friction_score?: number | null;
  pipeline_status?: string;
  deal_value?: number | null;
  deal_currency?: string;
  pitched_at?: string | null;
  notes?: string;
  leak_summary?: string;
  money_leak_summary?: string;
  money_leaks?: MoneyLeak[];
  defect_codes?: string[];
  /** JSON strings as returned by GET /api/leads. */
  defect_flags_json?: string;
  payload_json?: string;
  channels_json?: string;
  defect_flags?: unknown;
  proof_views?: number;
  last_viewed_at?: string | null;
  hot_view?: number | boolean;
  phone_type?: string;
  reception_number?: string;
  secondary_phone?: string;
  tech_stack?: string;
  next_followup_at?: string | null;
  followup_step?: number;
  owner_name?: string;
  owner_title?: string;
  owner_confidence?: number | string;
  synced_at?: string;
  /** Present on redacted rows. */
  locked?: boolean;
  teaser?: string;
  follower_bucket?: string;
  sniper_tags?: string[];
  followup_due?: boolean;
  tags?: string[];
  whatsapp_verified?: boolean;
  phone_state?: string;
  phone_state_label?: string;
  god?: boolean;
  god_explanation?: {
    qualified: boolean;
    tier_label?: string;
    rule_id?: string | null;
    rule_label?: string;
    score?: number;
    method?: string;
    thresholds?: Record<string, number>;
    factors?: { id: string; label: string; met: boolean; observed?: Record<string, unknown> }[];
  };
  social_profiles?: SocialProfile[];
  social_activity?: { state?: string; note?: string } | null;
  niche_findings?: AuditFinding[];
  audit_findings?: AuditFinding[];
  niche_detected?: string;
  rules_version?: string;
  audited_at?: string | null;
  audit_history?: AuditHistoryItem[];
  business_profile_url?: string;
  place_id?: string;
  last_audited_at?: string | null;
}

export interface LeadsResponse {
  ok: boolean;
  leads: Lead[];
  count: number;
  /** Filtered row count for the current query. NOT the billing meter. */
  total: number;
  /** Billing meter. NOT a row count. */
  monthly_used?: number;
}

export interface PitchResponse {
  ok: boolean;
  primary_channel?: string;
  initial_pitch?: string;
  footer?: string;
  day3_followup?: string;
  cold_email?: string;
}

export interface StatusResponse {
  ok: boolean;
  status?: string;
  tags?: string[];
  note?: string;
  deal_value?: number | null;
  deal_currency?: string;
  followup_cleared?: boolean;
  pitched_at?: string | null;
  next_followup_at?: string | null;
  followup_step?: number;
  followup_due?: boolean;
}

export interface BulkResponse {
  ok: boolean;
  updated?: number;
  requested?: number;
  suppressed?: number;
  status?: string;
}

export interface AddManualResponse {
  ok: boolean;
  created?: boolean;
  duplicate?: boolean;
  lead?: Lead;
  id?: number;
  proof_id?: string;
  friction_score?: number;
  audit?: { friction_score?: number; leak_summary?: string; defect_codes?: string[]; money_leaks?: MoneyLeak[] };
  quota?: { plan?: string; remaining?: number };
}

export interface DncEntry {
  id: number;
  normalized_domain?: string;
  phone?: string;
  reason?: string;
  created_at?: string;
}

export interface Branch {
  branch_id: number;
  name?: string;
  region_code?: string;
  leads?: number;
  pitched?: number;
  closed_value?: number;
  split_payout?: number;
  commission_split_pct?: number;
}

export interface ReferralsResponse {
  ok: boolean;
  code?: string;
  count?: number;
  cap?: number;
  credited?: boolean;
  credits?: { referred_user_id?: number; credit_kind?: string; credit_amount?: number; created_at?: string }[];
}

export interface UpgradeRequestRow {
  id?: number;
  plan?: string;
  requested_plan?: string;
  transaction_id?: string;
  method?: string;
  status?: string;
  admin_note?: string;
  created_at?: string;
}

export interface PaymentRow {
  id?: number;
  provider?: string;
  trx_id?: string;
  amount?: string;
  plan_requested?: string;
  status?: string;
  created_at?: string;
}

export interface SandboxAudit {
  friction_score?: number;
  friction_max?: number;
  leak_summary?: string;
  leak_count?: number;
  defect_codes?: string[];
  money_leaks?: MoneyLeak[];
  capability_tier?: string;
  primary_channel?: string;
  channels?: string[];
}

export interface SandboxResponse {
  ok: boolean;
  live?: boolean;
  sample?: boolean;
  niche?: string;
  city?: string;
  country?: string;
  audit?: SandboxAudit;
  teasers?: unknown[];
}

export interface HealthResponse {
  ok: boolean;
  service?: string;
  version?: string;
}

export interface ProviderStatus {
  id: string;
  label: string;
  priority: number;
  configured: boolean;
  free: boolean;
  key_storage: string;
}

export interface ProvidersResponse {
  ok: boolean;
  key_storage?: string;
  user_keys_supported?: boolean;
  byok_providers?: string[];
  user_keys?: { provider: string; masked: string; updated_at?: string }[];
  priority?: string[];
  modes?: string[];
  providers?: ProviderStatus[];
  dataforseo_evaluation?: {
    provider: string;
    phase1_status: string;
    decision: string;
    billing_model?: string;
    missing_before_activation?: string[];
    evaluation_reference?: string;
  };
  note?: string;
}

export interface DiscoveryMoneyLeak {
  code: string;
  label: string;
}

export interface DiscoveryCandidate {
  place_id?: string;
  place_hash?: string;
  proof_id?: string;
  business_name?: string;
  category?: string;
  address?: string;
  location?: string;
  country?: string;
  phone?: string;
  website?: string;
  normalized_domain?: string;
  rating?: number;
  reviews?: number;
  source_provider?: string;
  partition_id?: string;
  audit_status?: string;
  friction_score?: number | null;
  friction_band?: string | null;
  leak_summary?: string;
  defect_codes?: string[];
  money_leaks?: DiscoveryMoneyLeak[];
  primary_channel?: string;
  business_profile_url?: string;
  social_profiles?: SocialProfile[];
  social_activity?: { state?: string; note?: string };
  niche_findings?: AuditFinding[];
  niche_detected?: string;
  findings?: AuditFinding[];
  rules_version?: string;
  audited_at?: string;
  whatsapp_verified?: boolean;
  phone_state?: string;
  phone_state_label?: string;
  already_saved?: boolean;
}

export interface DiscoveryCounts {
  found?: number;
  unique?: number;
  accepted?: number;
  dnc_skipped?: number;
  filtered_skipped?: number;
  already_saved?: number;
  audited?: number;
  partitions_total?: number;
  partitions_failed?: number;
}

export interface DiscoveryProviderAttempt {
  provider: string;
  status: string;
  results?: number;
  reason?: string;
  error?: string;
}

export interface DiscoveryPlanLocation {
  location_id?: string;
  raw_input?: string;
  name?: string;
  label?: string;
  type?: string;
  country_code?: string;
  key?: string;
}

export interface DiscoveryPlanNiche {
  taxonomy_id?: string;
  name?: string;
  custom_phrase?: string;
  phrase?: string;
  source?: string;
  key?: string;
}

export interface DiscoveryPartition {
  partition_id: string;
  index?: number;
  country_code?: string;
  location?: DiscoveryPlanLocation;
  niche?: DiscoveryPlanNiche;
  query: string;
  fetch_limit?: number;
  target_alloc?: number;
  state?: string;
  found?: number;
  unique?: number;
  candidates?: number;
  error?: string;
}

export interface DiscoveryTargetSummary {
  scope: string;
  value: number;
  include_existing?: boolean;
  partitions?: number;
  locations?: number;
  niches?: number;
  max_intended?: number;
  fetch_ceiling?: number;
  explanation?: string;
}

export interface DiscoveryPlan {
  plan_version?: string;
  source_shape?: string;
  search: { mode: string; fetch_mode: string };
  filters?: { website?: string; min_rating?: number; min_reviews?: number; whatsapp?: string; reception?: string; email?: string };
  target: { scope: string; value: number; include_existing?: boolean };
  countries: string[];
  locations: DiscoveryPlanLocation[];
  niches: DiscoveryPlanNiche[];
  partitions: DiscoveryPartition[];
  target_summary: DiscoveryTargetSummary;
  warnings?: { code: string; message: string }[];
}

export interface DiscoveryPlanPreviewResponse {
  ok: boolean;
  preview?: boolean;
  plan: DiscoveryPlan;
  plan_version?: string;
  partition_count?: number;
  partitions?: DiscoveryPartition[];
  target_summary?: DiscoveryTargetSummary;
  coverage_summary?: { provider_mode?: string; provider_available?: boolean; note?: string };
  warnings?: { code: string; message: string }[];
  usage?: UsageInfo;
}

export interface UsageInfo {
  plan: string;
  enforcement?: string;
  daily_limit?: number | null;
  daily_used?: number;
  monthly_limit?: number | null;
  monthly_used?: number;
  remaining: number;
  god_limit?: number;
  god_used?: number;
  burst_limit?: number | null;
  burst_used?: number | null;
  burst_remaining?: number | null;
  burst_window_hours?: number;
  ledger_accepted_this_month?: number | null;
  proposal?: Record<string, unknown> | null;
  proposal_enforced?: { monthly?: boolean; burst?: boolean };
}

export interface UsageResponse {
  ok: boolean;
  usage: UsageInfo;
}

export interface DiscoveryJob {
  id: number;
  job_type?: string;
  status: string;
  location?: string;
  category?: string;
  country?: string;
  mode?: string;
  limit?: number;
  query?: string;
  provider_used?: string | null;
  provider_attempts?: DiscoveryProviderAttempt[];
  counts?: DiscoveryCounts | null;
  plan_version?: string | null;
  normalized_plan?: DiscoveryPlan | null;
  target_summary?: DiscoveryTargetSummary | null;
  partitions?: DiscoveryPartition[];
  warnings?: { code: string; message: string }[];
  error_summary?: string;
  checkpoint?: { processed_units?: number; total_units?: number; pending_units?: number; retries?: number; updated_at?: string } | null;
  failed_units?: { partition_id: string; query?: string; error?: string; retry_count?: number }[];
  queued_units?: number;
  can_pause?: boolean;
  can_resume?: boolean;
  can_cancel?: boolean;
  can_retry?: boolean;
  created_at?: string;
  updated_at?: string;
  candidates?: DiscoveryCandidate[];
}

export interface DiscoveryJobResponse {
  ok: boolean;
  job: DiscoveryJob;
}

export interface DiscoveryJobsResponse {
  ok: boolean;
  jobs: DiscoveryJob[];
}

export interface LeadDetailResponse {
  ok: boolean;
  lead: Lead;
}

export interface LeadAuditResponse {
  ok: boolean;
  id: number;
  friction_score: number;
  audit_status: string;
  last_audited_at: string;
  audit: {
    friction_score?: number;
    leak_summary?: string;
    defect_codes?: string[];
    findings?: AuditFinding[];
    niche_findings?: AuditFinding[];
    niche_detected?: string;
    social_profiles?: SocialProfile[];
    phone_state?: string;
    phone_state_label?: string;
    rules_version?: string;
    audited_at?: string;
  };
  audit_history?: AuditHistoryItem[];
  rule_note?: string;
}
