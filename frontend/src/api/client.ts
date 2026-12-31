// Single API client (RS-07 section 4.2). Every request goes through here so
// credentials, error normalisation, timeouts and the 401 policy are uniform.
// No ?email= is ever appended: browser session routes ignore it (API_CONTRACT).

import { ApiError, type ApiFieldError } from "../lib/errors.ts";

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  query?: Record<string, QueryValue> | URLSearchParams;
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** When false, a 401 does not trigger the global signed-out handler (auth screens). */
  coordinate401?: boolean;
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ClientDeps {
  fetchImpl?: FetchLike;
  baseUrl?: string;
}

let unauthenticatedHandler: (() => void) | null = null;
let signalled = false;

/** One coordinated re-authentication path; repeated 401s do not loop. */
export function setUnauthenticatedHandler(handler: (() => void) | null): void {
  unauthenticatedHandler = handler;
  signalled = false;
}

export function resetUnauthenticatedLatch(): void {
  signalled = false;
}

function buildQuery(query: RequestOptions["query"]): string {
  if (!query) return "";
  let params: URLSearchParams;
  if (query instanceof URLSearchParams) {
    params = query;
  } else {
    params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "" || value === false) continue;
      params.set(key, value === true ? "1" : String(value));
    }
  }
  const text = params.toString();
  return text ? "?" + text : "";
}

async function parseBody(res: Response): Promise<{ data: unknown; malformed: boolean }> {
  const text = await res.text();
  if (!text) return { data: null, malformed: false };
  try {
    return { data: JSON.parse(text), malformed: false };
  } catch {
    return { data: null, malformed: true };
  }
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export async function request<T>(method: string, path: string, options: RequestOptions = {}, deps: ClientDeps = {}): Promise<T> {
  const doFetch: FetchLike = deps.fetchImpl || ((input, init) => fetch(input, init));
  const isWrite = method !== "GET" && method !== "HEAD";
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 30000;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  const headers: Record<string, string> = { accept: "application/json" };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  let res: Response;
  try {
    res = await doFetch((deps.baseUrl || "") + path + buildQuery(options.query), {
      method,
      headers,
      body,
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (options.signal?.aborted && !timedOut) throw err; // caller cancelled; not a failure
    throw new ApiError({
      status: 0,
      code: timedOut ? "TIMEOUT" : "NETWORK",
      message: timedOut ? "Request timed out" : "Network unavailable",
      outcomeUnknown: isWrite,
    });
  }
  clearTimeout(timer);
  const parsed = await parseBody(res);
  const record = asRecord(parsed.data);
  const retryHeader = Number(res.headers.get("retry-after"));
  if (!res.ok || record.ok === false) {
    const code = typeof record.code === "string" ? record.code : "";
    const message =
      typeof record.message === "string" ? record.message : typeof record.error === "string" && record.error !== "INTERNAL_ERROR" ? record.error : "";
    const retryAfter = typeof record.retry_after === "number" ? record.retry_after : Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : null;
    const status = res.ok ? 400 : res.status;
    const suggestions = Array.isArray(record.suggestions)
      ? (record.suggestions as unknown[]).filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object").map((item) => ({
          name: typeof item.name === "string" ? item.name : undefined,
          label: typeof item.label === "string" ? item.label : undefined,
          value: typeof item.value === "string" ? item.value : undefined,
          country_code: typeof item.country_code === "string" ? item.country_code : undefined,
        }))
      : [];
    const errors: ApiFieldError[] = Array.isArray(record.errors)
      ? (record.errors as unknown[]).filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object").map((item) => ({
          code: typeof item.code === "string" ? item.code : undefined,
          field: typeof item.field === "string" ? item.field : undefined,
          message: typeof item.message === "string" ? item.message : "",
        })).filter((item) => item.message)
      : [];
    const err = new ApiError({ status, code, message, retryAfter, suggestions, errors, query: typeof record.query === "string" ? record.query : "" });
    if (err.kind === "unauthenticated" && options.coordinate401 !== false && !signalled) {
      signalled = true;
      unauthenticatedHandler?.();
    }
    throw err;
  }
  if (parsed.malformed) {
    throw new ApiError({ status: res.status, code: "MALFORMED", message: "Malformed response", outcomeUnknown: isWrite });
  }
  return parsed.data as T;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>("GET", path, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) => request<T>("POST", path, { ...options, body: body ?? {} }),
};

/** Authenticated file download (CSV/JSON export). Errors are normalised like every other request. */
export async function requestBlob(path: string, deps: ClientDeps = {}): Promise<{ blob: Blob; filename: string }> {
  const doFetch: FetchLike = deps.fetchImpl || ((input, init) => fetch(input, init));
  let res: Response;
  try {
    res = await doFetch(path, { method: "GET", credentials: "same-origin", cache: "no-store", headers: { accept: "text/csv,application/json" } });
  } catch {
    throw new ApiError({ status: 0, code: "NETWORK", message: "Network unavailable" });
  }
  if (!res.ok) {
    const parsed = await parseBody(res);
    const record = asRecord(parsed.data);
    throw new ApiError({ status: res.status, code: typeof record.code === "string" ? record.code : "", message: typeof record.message === "string" ? record.message : "" });
  }
  const disposition = res.headers.get("content-disposition") || "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return { blob: await res.blob(), filename: match ? match[1] : "" };
}
