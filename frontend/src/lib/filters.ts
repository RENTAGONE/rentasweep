// Lead list query model (RS-02 section 9). Only filters the Worker supports
// server-side are exposed: GET /api/leads accepts q, status, channel, track,
// zone, hot_view, sniper, followup_due, sort, limit, offset.

export const SNIPER_FILTERS = [
  { value: "BURNING_AD_SPEND", label: "Burning ad spend" },
  { value: "RICH_NO_WEBSITE", label: "Rich, no website" },
  { value: "DIRECT_MOBILE", label: "Direct mobile" },
  { value: "RECEPTION", label: "Reception / landline" },
] as const;

export const SORT_OPTIONS = [
  { value: "", label: "Highest friction" },
  { value: "newest", label: "Newest" },
  { value: "views_desc", label: "Most Proof Card views" },
  { value: "followup", label: "Follow-up soonest" },
] as const;

// Status filter values the Worker accepts. "Demo" also matches "Demo Sent" and
// "Lost" also matches "Dropped" on the server.
export const STATUS_FILTERS = ["New", "Pitched", "Replied", "Demo", "Closed", "Lost"] as const;

// Exact-match values for the primary_channel column.
export const CHANNEL_FILTERS = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "sms", label: "SMS" },
  { value: "messenger", label: "Messenger" },
  { value: "instagram", label: "Instagram" },
  { value: "email", label: "Email" },
  { value: "call", label: "Call" },
] as const;

export const PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

export interface LeadQuery {
  q: string;
  status: string;
  channel: string;
  sniper: string;
  followupDue: boolean;
  hotView: boolean;
  sort: string;
  /** Zero-based page index. */
  page: number;
  pageSize: number;
}

export const EMPTY_QUERY: LeadQuery = {
  q: "",
  status: "",
  channel: "",
  sniper: "",
  followupDue: false,
  hotView: false,
  sort: "",
  page: 0,
  pageSize: DEFAULT_PAGE_SIZE,
};

const SNIPER_VALUES: readonly string[] = SNIPER_FILTERS.map((f) => f.value);
const SORT_VALUES: readonly string[] = SORT_OPTIONS.map((f) => f.value);
const STATUS_VALUES: readonly string[] = STATUS_FILTERS;
const CHANNEL_VALUES: readonly string[] = CHANNEL_FILTERS.map((f) => f.value);

function pick(value: string | null, allowed: readonly string[]): string {
  return value && allowed.includes(value) ? value : "";
}

function intIn(value: string | null, min: number, max: number, fallback: number): number {
  if (value === null || !/^\d+$/.test(value)) return fallback;
  const n = Number(value);
  return n >= min && n <= max ? n : fallback;
}

/** Unknown or stale values in a URL are ignored rather than submitted blindly. */
export function queryFromParams(params: URLSearchParams): LeadQuery {
  return {
    q: (params.get("q") || "").trim().slice(0, 120),
    status: pick(params.get("status"), STATUS_VALUES),
    channel: pick(params.get("channel"), CHANNEL_VALUES),
    sniper: pick(params.get("sniper"), SNIPER_VALUES),
    followupDue: params.get("followup_due") === "1",
    hotView: params.get("hot_view") === "1",
    sort: pick(params.get("sort"), SORT_VALUES),
    page: intIn(params.get("page"), 0, 10000, 0),
    pageSize: PAGE_SIZES.includes(Number(params.get("size")) as 25 | 50 | 100) ? Number(params.get("size")) : DEFAULT_PAGE_SIZE,
  };
}

/** URL form (page is 1-based in the address bar). Only non-default values are written. */
export function queryToParams(query: LeadQuery): URLSearchParams {
  const p = new URLSearchParams();
  if (query.q) p.set("q", query.q);
  if (query.status) p.set("status", query.status);
  if (query.channel) p.set("channel", query.channel);
  if (query.sniper) p.set("sniper", query.sniper);
  if (query.followupDue) p.set("followup_due", "1");
  if (query.hotView) p.set("hot_view", "1");
  if (query.sort) p.set("sort", query.sort);
  if (query.page > 0) p.set("page", String(query.page));
  if (query.pageSize !== DEFAULT_PAGE_SIZE) p.set("size", String(query.pageSize));
  return p;
}

/** Request form for GET /api/leads and GET /api/leads/export (same filters). */
export function queryToApiParams(query: LeadQuery, withPaging = true): URLSearchParams {
  const p = new URLSearchParams();
  if (query.q) p.set("q", query.q);
  if (query.status) p.set("status", query.status);
  if (query.channel) p.set("channel", query.channel);
  if (query.sniper) p.set("sniper", query.sniper);
  if (query.followupDue) p.set("followup_due", "1");
  if (query.hotView) p.set("hot_view", "1");
  if (query.sort) p.set("sort", query.sort);
  if (withPaging) {
    p.set("limit", String(Math.min(query.pageSize, MAX_PAGE_SIZE)));
    p.set("offset", String(query.page * query.pageSize));
  }
  return p;
}

export function activeFilterCount(query: LeadQuery): number {
  return [query.q, query.status, query.channel, query.sniper].filter(Boolean).length + (query.followupDue ? 1 : 0) + (query.hotView ? 1 : 0);
}

/** Changing any filter, sort or page size resets to the first page. */
export function withFilter(query: LeadQuery, patch: Partial<Omit<LeadQuery, "page">>): LeadQuery {
  return { ...query, ...patch, page: 0 };
}

export function clearFilters(query: LeadQuery): LeadQuery {
  return { ...EMPTY_QUERY, sort: query.sort, pageSize: query.pageSize };
}

export function pageCount(total: number, pageSize: number): number {
  return total > 0 ? Math.ceil(total / pageSize) : 0;
}
