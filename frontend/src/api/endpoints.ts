// Typed endpoint wrappers. UI code calls these; it never builds ad hoc fetches.

import { api, requestBlob } from "./client.ts";
import type { RequestOptions } from "./client.ts";
import type {
  AddManualResponse,
  Branch,
  CliHandoffResponse,
  DevicePairStatusResponse,
  DeviceStartResponse,
  OwnerAuthStatus,
  ScheduledJobsResponse,
  BulkResponse,
  DiscoveryJobResponse,
  DiscoveryJobsResponse,
  DncEntry,
  HealthResponse,
  Lead,
  LeadAuditResponse,
  LeadDetailResponse,
  AuditRulesResponse,
  LeadsResponse,
  Me,
  PaymentRow,
  PitchResponse,
  ProvidersResponse,
  PublicConfig,
  ReferralsResponse,
  SandboxResponse,
  StatusResponse,
  UpgradeRequestRow,
  DiscoveryPlanPreviewResponse,
  UsageResponse,
} from "./types.ts";
import { queryToApiParams } from "../lib/filters.ts";
import type { LeadQuery } from "../lib/filters.ts";

export const getConfig = (o?: RequestOptions) => api.get<PublicConfig>("/api/config", o);
export const getSuggestions = (kind: "niche" | "place" | "area" | "city", q: string, country?: string) =>
  api.get<{ ok: boolean; kind: string; suggestions: { value: string; label: string; country?: string; type?: string }[] }>("/api/suggest", { query: { kind, q, country: country || "" } });
export const getHealth = (o?: RequestOptions) => api.get<HealthResponse>("/api/health", o);
export const getMe = (o?: RequestOptions) => api.get<Me>("/api/auth/me", o);

// Auth screens must not trigger the global signed-out redirect themselves.
const AUTH: RequestOptions = { coordinate401: false };
export const requestCode = (email: string) => api.post<{ ok: boolean; sent?: boolean; message?: string }>("/api/auth/request-code", { email }, AUTH);
export const signup = (email: string, name: string, referral_code?: string) =>
  api.post<{ ok: boolean; created?: boolean; existing?: boolean; verification_required?: boolean; email?: string; plan?: string; redirect?: string }>(
    "/api/auth/signup",
    { email, name: name || undefined, referral_code: referral_code || undefined },
    AUTH,
  );
export const verifyCode = (body: { email?: string; code?: string; magic?: string }) =>
  api.post<{ ok: boolean; email?: string; plan?: string }>("/api/auth/verify", body, AUTH);
export const logout = () => api.post<{ ok: boolean }>("/api/auth/logout", {}, AUTH);
export const saveProfile = (name: string) => api.post<{ ok: boolean; name?: string }>("/api/auth/profile", { name });
export const approveDevice = (user_code: string) =>
  api.post<{ ok: boolean; approved?: boolean; user_code?: string }>("/api/auth/device/approve", { user_code }, AUTH);
export const revokeDevice = (device_hash: string) => api.post<{ ok: boolean; revoked?: number }>("/api/auth/device/revoke", { device_hash });
export const startDevicePairing = () => api.post<DeviceStartResponse>("/api/auth/device/start", {}, AUTH);
export const devicePairStatus = (user_code: string) => api.get<DevicePairStatusResponse>("/api/auth/device/status", { ...AUTH, query: { user_code } });
export const ownerLogin = (body: { email: string; password?: string; code?: string }) =>
  api.post<{ ok: boolean; email?: string; plan?: string }>("/api/auth/owner-login", body, AUTH);
export const getOwnerAuthStatus = () => api.get<{ ok: boolean; owner_auth: OwnerAuthStatus }>("/api/owner/auth/status");
export const setupOwnerAuth = (body: { password?: string; generate_totp?: boolean; disable_totp?: boolean }) =>
  api.post<{ ok: boolean; owner_auth: OwnerAuthStatus; totp_secret?: string; otpauth_url?: string }>("/api/owner/auth/setup", body);
export const createCliHandoff = (plan: Record<string, unknown>) =>
  api.post<CliHandoffResponse>("/api/cli/handoff", { plan });
export const listScheduledJobs = () => api.get<ScheduledJobsResponse>("/api/scheduled-jobs");
export const createScheduledJob = (body: Record<string, unknown>) =>
  api.post<{ ok: boolean; schedule?: { id: number } }>("/api/scheduled-jobs", body);
export const scheduledJobAction = (id: number, action: "pause" | "resume" | "delete" | "run-now") =>
  api.post<{ ok: boolean; job?: DiscoveryJobResponse["job"] }>(`/api/scheduled-jobs/${id}/${action}`, {}, { timeoutMs: 120000 });

export const sandboxAudit = (url: string, o?: RequestOptions) => api.get<SandboxResponse>("/api/sandbox", { ...o, query: { url } });

export const getProviders = () => api.get<ProvidersResponse>("/api/providers");
export const startDiscovery = (body: Record<string, unknown>) =>
  api.post<DiscoveryJobResponse>("/api/discovery/jobs", body, { timeoutMs: 120000 });
export const previewDiscoveryPlan = (body: Record<string, unknown>) =>
  api.post<DiscoveryPlanPreviewResponse>("/api/discovery/plan", body, { timeoutMs: 30000 });
export const getUsage = () => api.get<UsageResponse>("/api/usage");
export const getDiscoveryJob = (id: number) => api.get<DiscoveryJobResponse>(`/api/discovery/jobs/${id}`);
export const listDiscoveryJobs = (limit = 5) => api.get<DiscoveryJobsResponse>("/api/discovery/jobs", { query: { limit } });
export const discoveryJobAction = (id: number, action: "run" | "pause" | "resume" | "cancel" | "retry", body: Record<string, unknown> = {}) =>
  api.post<DiscoveryJobResponse>(`/api/discovery/jobs/${id}/${action}`, body, { timeoutMs: 120000 });
export const saveProviderKey = (provider: string, api_key: string) =>
  api.post<{ ok: boolean; provider: string; masked: string }>("/api/providers/keys", { provider, api_key });
export const deleteProviderKey = (provider: string) =>
  api.post<{ ok: boolean; provider: string; deleted: number }>("/api/providers/keys/delete", { provider });
export const resolveGeo = (body: { query: string; country?: string }) =>
  api.post<{ ok: boolean; resolved: boolean; ambiguous: boolean; candidates: { name: string; label: string; type: string; country_code: string; coords: string; lat: number | null; lng: number | null }[]; selected?: { name: string; country_code: string; coords: string } | null; bounds: Record<string, unknown>; message: string; microgrid?: { enabled: boolean; strategy: string } }>("/api/geo/resolve", body);
export const listSavedLocations = () => api.get<{ ok: boolean; locations: { id: number; name: string; raw_input: string; country_code: string; coords: string; radius_km: number }[] }>("/api/saved-locations");
export const addSavedLocation = (body: { name: string; raw_input?: string; country?: string; coords?: string }) => api.post<{ ok: boolean; location: { id: number; name: string } }>("/api/saved-locations", body);
export const deleteSavedLocation = (id: number) => api.post<{ ok: boolean; deleted: number }>("/api/saved-locations/delete", { id });

export const listLeads = (query: LeadQuery, o?: RequestOptions) => api.get<LeadsResponse>("/api/leads", { ...o, query: queryToApiParams(query) });
export const getLead = (id: number, o?: RequestOptions) => api.get<LeadDetailResponse>(`/api/leads/${id}`, o);
export const auditLeadNow = (id: number) => api.post<LeadAuditResponse>("/api/leads/audit", { id }, { timeoutMs: 75000 });
export const getAuditRules = (o?: RequestOptions) => api.get<AuditRulesResponse>("/api/audit-rules", o);
export const setLeadStatus = (body: { id: number; status: string; note?: string; deal_value?: number; deal_currency?: string; advance_followup?: boolean; tags?: string[] }) =>
  api.post<StatusResponse>("/api/leads/status", body);
export const bulkLeads = (body: { ids: number[]; status?: string; advance_followup?: boolean; suppress?: { domain?: string; phone?: string }[] }) =>
  api.post<BulkResponse>("/api/leads/bulk", body);
export const deleteLeads = (ids: number[]) => api.post<{ ok: boolean; deleted?: number }>("/api/leads/delete", { ids });
export const addManualLead = (body: Record<string, unknown>) => api.post<AddManualResponse>("/api/leads/add-manual", body, { timeoutMs: 75000 });
export const pitchFor = (id: number, language: string) => api.post<PitchResponse>("/api/leads/pitch", { id, language });
export const huntOwner = (lead_id: number, url: string) =>
  api.post<{ ok: boolean; candidates?: { name?: string; title?: string; url?: string; confidence?: number | string }[]; message?: string }>(
    "/api/leads/hunt-owner",
    { lead_id, url },
    { timeoutMs: 60000 },
  );
export const pushWebhook = (ids: number[], url?: string) => api.post<{ ok: boolean; pushed?: number; skipped_dnc?: number; message?: string }>("/api/leads/push-webhook", { ids, url: url || undefined });
export const testWebhook = (url?: string) => api.post<{ ok: boolean; sent?: boolean; status?: number; ping?: unknown }>("/api/leads/test-webhook", { url: url || undefined });
export const exportLeads = (query: LeadQuery, format: "csv" | "json") => {
  const p = queryToApiParams(query, false);
  p.set("format", format);
  return requestBlob("/api/leads/export?" + p.toString());
};

export const listDnc = () => api.get<{ ok: boolean; entries: DncEntry[] }>("/api/dnc");
export const addDnc = (body: { domain?: string; phone?: string; reason?: string }) => api.post<{ ok: boolean; duplicate?: boolean; domain?: string; phone?: string }>("/api/dnc", body);
export const deleteDnc = (ids: number[]) => api.post<{ ok: boolean; deleted?: number }>("/api/dnc/delete", { ids });

export const saveAgencyProfile = (body: { agency_name?: string; agency_contact?: string; booking_url?: string; webhook_url?: string; rotate_api_key?: boolean }) =>
  api.post<{ ok: boolean; agency_name?: string; agency_contact?: string; booking_url?: string; webhook_url?: string; api_key?: string }>("/api/agency/profile", body);
export const branchSummary = () => api.get<{ ok: boolean; branches: Branch[] }>("/api/branches/summary");
export const mintBranch = (body: Record<string, unknown>) => api.post<{ ok: boolean; branch_id?: number; branch?: Branch & { id?: number } }>("/api/branches/mint", body);

export const getReferrals = () => api.get<ReferralsResponse>("/api/referrals");
export const requestUpgrade = (body: { plan: string; method: string; transaction_id: string; contact_handle?: string; note?: string; amount?: string }) =>
  api.post<{ ok: boolean; status?: string; transaction_id?: string; method?: string }>("/api/upgrades/request", body);
export const myUpgrades = () => api.get<{ ok: boolean; upgrade_requests: UpgradeRequestRow[]; payments: PaymentRow[] }>("/api/upgrades/mine");

export type { Lead };
