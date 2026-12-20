// URL safety helpers (RS-07 section 11, RS-09 section 8).

/**
 * Accept only same-origin, allowlisted in-app paths for post-login redirects.
 * Anything else (absolute URLs, protocol-relative, backslashes, control
 * characters, unknown prefixes) falls back to the supplied default.
 */
export function safeReturnPath(raw: unknown, allowedPrefixes: readonly string[], fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return fallback;
  const path = value.split(/[?#]/)[0];
  const ok = allowedPrefixes.some((prefix) => path === prefix || path.startsWith(prefix.endsWith("/") ? prefix : prefix + "/"));
  return ok ? value : fallback;
}

/** Only http and https destinations may be rendered as external links. */
export function safeExternalUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim();
  if (!value) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : "https://" + value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.toString();
  } catch {
    return "";
  }
}

/** Normalise a visitor-typed website for submission without changing its destination. */
export function normaliseWebsiteInput(raw: string): { ok: boolean; value: string; reason: string } {
  const value = raw.trim();
  if (!value) return { ok: false, value, reason: "Enter a website address." };
  if (/\s/.test(value)) return { ok: false, value, reason: "A website address cannot contain spaces." };
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value)) {
    return { ok: false, value, reason: "Only http and https addresses are supported." };
  }
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    if (!url.hostname.includes(".")) return { ok: false, value, reason: "Enter a full address such as example.com." };
    return { ok: true, value, reason: "" };
  } catch {
    return { ok: false, value, reason: "That does not look like a valid website address." };
  }
}
