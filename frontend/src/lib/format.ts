// Presentation helpers. None of these invent values: missing stays missing.

export function formatDateTime(raw: unknown): string {
  if (typeof raw !== "string" || !raw) return "";
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatDate(raw: unknown): string {
  if (typeof raw !== "string" || !raw) return "";
  // A month string such as "2026-12" is a month, not December 1st.
  const monthOnly = /^(\d{4})-(\d{2})$/.exec(raw.trim());
  if (monthOnly) {
    const month = Number(monthOnly[2]);
    const year = Number(monthOnly[1]);
    if (month >= 1 && month <= 12) {
      return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(undefined, { year: "numeric", month: "long", timeZone: "UTC" });
    }
  }
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatCount(n: unknown): string {
  return typeof n === "number" && Number.isFinite(n) ? n.toLocaleString() : "";
}

export interface QuotaView {
  /** "known" when the server gave a numeric limit; "unlimited" only for the documented -1. */
  state: "known" | "unlimited" | "unknown";
  used: number | null;
  limit: number | null;
  remaining: number | null;
  /** 0..1, only when a numeric limit is known. */
  ratio: number | null;
  exhausted: boolean;
  text: string;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Quota math from server fields. An unknown limit is never treated as unlimited. */
export function quotaView(used: unknown, limit: unknown, remaining?: unknown): QuotaView {
  const u = num(used);
  const l = num(limit);
  const r = num(remaining);
  if (l === -1) {
    return { state: "unlimited", used: u, limit: -1, remaining: -1, ratio: null, exhausted: false, text: u === null ? "Unlimited" : `${u.toLocaleString()} used, unlimited` };
  }
  if (l === null || l < 0) {
    return { state: "unknown", used: u, limit: null, remaining: r, ratio: null, exhausted: false, text: u === null ? "Usage unavailable" : `${u.toLocaleString()} used, limit unavailable` };
  }
  const rem = r !== null ? r : u !== null ? Math.max(0, l - u) : null;
  const ratio = u !== null && l > 0 ? Math.min(1, u / l) : null;
  return {
    state: "known",
    used: u,
    limit: l,
    remaining: rem,
    ratio,
    exhausted: rem !== null && rem <= 0,
    text: u === null ? `Limit ${l.toLocaleString()}` : `${u.toLocaleString()} of ${l.toLocaleString()} used`,
  };
}

export function hostOf(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const value = raw.trim();
    // Non-http schemes (javascript:, data:, ...) are never presented as a host.
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value)) return "";
    return new URL(/^https?:\/\//i.test(value) ? value : "https://" + value).hostname.replace(/^www\./, "");
  } catch {
    return raw.trim();
  }
}
