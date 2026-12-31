// Central error taxonomy (RS-07 section 10, RS-09 section 7.3).
// Raw server text is never shown for unexpected failures. Known stable codes
// get plain-language copy; the code itself is kept for diagnostics.

export type ErrorKind =
  | "network"
  | "timeout"
  | "unauthenticated"
  | "forbidden"
  | "hold"
  | "suspended"
  | "maintenance"
  | "payload"
  | "csrf"
  | "feature"
  | "tier"
  | "quota"
  | "god_limit"
  | "rate"
  | "validation"
  | "not_found"
  | "conflict"
  | "webhook"
  | "server"
  | "malformed"
  | "unknown";

export interface ApiFieldError {
  code?: string;
  field?: string;
  message: string;
}

export interface ApiErrorInit {
  status: number;
  code: string;
  message: string;
  retryAfter?: number | null;
  /** True when a mutation may or may not have reached the server. */
  outcomeUnknown?: boolean;
  /** Place name suggestions for a near-miss location error. */
  suggestions?: PlaceSuggestion[];
  /** All field errors the server returned for a validation failure. */
  errors?: ApiFieldError[];
  /** The typed location the server did not find. */
  query?: string;
}

export interface PlaceSuggestion {
  name?: string;
  label?: string;
  value?: string;
  country_code?: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  kind: ErrorKind;
  retryAfter: number | null;
  outcomeUnknown: boolean;
  suggestions: PlaceSuggestion[];
  errors: ApiFieldError[];
  query: string;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.retryAfter = init.retryAfter ?? null;
    this.outcomeUnknown = Boolean(init.outcomeUnknown);
    this.suggestions = Array.isArray(init.suggestions) ? init.suggestions : [];
    this.errors = Array.isArray(init.errors) ? init.errors : [];
    this.query = init.query || "";
    this.kind = classify(init.status, init.code);
  }
}

export function classify(status: number, code: string): ErrorKind {
  switch (code) {
    case "NETWORK":
      return "network";
    case "TIMEOUT":
      return "timeout";
    case "MALFORMED":
      return "malformed";
    case "ACCOUNT_ON_HOLD":
      return "hold";
    case "ACCOUNT_SUSPENDED":
      return "suspended";
    case "MAINTENANCE_MODE":
      return "maintenance";
    case "PAYLOAD_TOO_LARGE":
      return "payload";
    case "CSRF_REJECTED":
      return "csrf";
    case "FEATURE_DISABLED":
    case "SIGNUP_DISABLED":
      return "feature";
    case "TIER_LOCKED":
      return "tier";
    case "QUOTA_EXCEEDED":
      return "quota";
    case "GOD_TIER_LIMIT":
      return "god_limit";
    case "RATE_LIMITED":
      return "rate";
    case "WEBHOOK_FAILED":
      return "webhook";
    case "DUPLICATE_TRX":
    case "ACCOUNT_EXISTS":
      return "conflict";
    case "INVALID_INPUT":
      return "validation";
    default:
      break;
  }
  if (status === 401) return "unauthenticated";
  if (status === 413) return "payload";
  if (status === 429) return "rate";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 400 || status === 422) return "validation";
  if (status >= 500) return "server";
  return "unknown";
}

export interface ErrorView {
  kind: ErrorKind;
  title: string;
  message: string;
  /** Field-level messages, when the server returned more than one. */
  details: string[];
  /** Safe for the user to try the same read again. Mutations are never auto-retried. */
  retryable: boolean;
  code: string;
}

// Codes whose server-supplied message is curated and safe to show as detail.
const SAFE_DETAIL = new Set([
  "INVALID_INPUT",
  "RATE_LIMITED",
  "QUOTA_EXCEEDED",
  "GOD_TIER_LIMIT",
  "FEATURE_DISABLED",
  "SIGNUP_DISABLED",
  "TIER_LOCKED",
  "DUPLICATE_TRX",
  "ACCOUNT_EXISTS",
  "BRANCH_FORBIDDEN",
  "EMAIL_NOT_CONFIGURED",
  "WEBHOOK_FAILED",
  "NOT_FOUND",
  "LOCATION_NOT_FOUND",
  "LOCATION_COUNTRY_MISMATCH",
  "INVALID_COUNTRY",
  "INVALID_LOCATION",
  "LOCATION_COUNTRY_REQUIRED",
  "TARGET_INVALID",
  "TARGET_TOO_LARGE",
  "PLAN_TOO_LARGE",
  "NICHE_EMPTY",
  "NICHE_INVALID_ALPHA",
  "INVALID_FILTER",
  "PROVIDER_NOT_CONFIGURED",
]);

export function describeError(err: unknown): ErrorView {
  if (!(err instanceof ApiError)) {
    return {
      kind: "unknown",
      title: "Something unexpected happened",
      message: "The action did not complete. Refresh the page and try again.",
      details: [],
      retryable: true,
      code: "CLIENT",
    };
  }
  const detail = (SAFE_DETAIL.has(err.code) || err.kind === "validation") && err.message ? err.message : "";
  const seenDetails = new Set<string>();
  const details = err.errors
    .map((item) => {
      const text = String(item.message || "").trim();
      if (!text) return "";
      const field = String(item.field || "").trim();
      return field && !text.toLowerCase().includes(field.toLowerCase()) ? field + ": " + text : text;
    })
    .filter((text) => { if (!text || seenDetails.has(text)) return false; seenDetails.add(text); return true; });
  if (err.code === "DNC_SUPPRESSED") {
    return {
      kind: "conflict",
      title: "On your Do Not Contact list",
      message: (err.message || "This business is on your Do Not Contact list. Remove the DNC entry on Tools before adding it."),
      details,
      retryable: false,
      code: err.code,
    };
  }
  const unsure = err.outcomeUnknown
    ? " We could not confirm whether the change was saved. Refresh to check before trying again."
    : "";
  // Server detail is shown for curated codes, except where our own guidance is more useful
  // than the server text (rate limits need the wait time; validation uses the detail directly).
  const ownGuidance = err.kind === "rate";
  const base = (title: string, message: string, retryable = false): ErrorView => ({
    kind: err.kind,
    title,
    message: (detail && err.kind !== "validation" && !ownGuidance ? detail : message) + unsure,
    details,
    retryable,
    code: err.code,
  });
  switch (err.kind) {
    case "network":
      return base("You appear to be offline", "We could not reach RentaSweep. Check your connection. Nothing was changed on your account unless you see a confirmation.", true);
    case "timeout":
      return base("The request timed out", "RentaSweep took too long to respond.", true);
    case "unauthenticated":
      return base("Your session has ended", "Sign in again to continue. Your account data on this screen has been cleared.");
    case "hold":
      return base("Your account is on hold", "Reading your data still works, but changes and exports are paused. Contact support to resolve the hold.");
    case "suspended":
      return base("This account is suspended", "Access to this account is currently disabled. Contact support.");
    case "maintenance":
      return base("RentaSweep is under maintenance", "Changes are paused for a short time. Reading your data still works. Try again shortly.");
    case "payload":
      return base("That request was too large", "Reduce the amount you are sending (for example, select fewer rows) and try again.");
    case "csrf":
      return base("The request was rejected for security reasons", "Reload the page and try once more. If it keeps happening, contact support.");
    case "feature":
      return base("This feature is unavailable", "It is turned off in this environment right now.");
    case "tier":
      return base("Not available on your plan", "Your current plan or role does not include this action.");
    case "quota":
      return base("Quota used", "You have used your allowance for this period. Nothing was added.");
    case "god_limit":
      return base("GOD-TIER limit reached", "Your plan's GOD-TIER allowance is used up.");
    case "rate":
      return base(
        "Too many requests",
        err.retryAfter ? `Wait about ${Math.ceil(err.retryAfter / 60)} minute(s) and try again.` : "Wait a moment and try again.",
        true,
      );
    case "validation":
      return base("Check the details and try again", detail || (details.length ? details.join(" ") : "Some of the information was not accepted."));
    case "not_found":
      return base("We could not find that", "It may have been removed, or you may not have access.");
    case "conflict":
      return base("That already exists", "The request conflicts with existing data.");
    case "webhook":
      return base("Webhook failed", "The webhook target did not accept the request.");
    case "malformed":
      return base("Unexpected response", "RentaSweep returned data this screen cannot read. Nothing was shown or saved.", true);
    case "server":
      return base("Something went wrong on our side", "Try again in a moment.", true);
    case "forbidden":
      return base("You do not have access to that", "The server declined this request.");
    default:
      return base("The request did not complete", "Try again, or refresh the page.", true);
  }
}
