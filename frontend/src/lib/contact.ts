// Contact route classification (RS-01 Journey D, RS-05 section 10).
// Classification comes ONLY from backend-supplied evidence: the `sniper_tags`
// codes DIRECT_MOBILE and RECEPTION. Nothing is inferred from number shape.

export type ContactKind = "direct_mobile" | "reception" | "both" | "unknown";

export interface ContactSource {
  sniper_tags?: unknown;
  phone?: unknown;
  reception_number?: unknown;
  secondary_phone?: unknown;
  email?: unknown;
}

export interface ContactView {
  kind: ContactKind;
  /** Visible label. Always shown as text next to any icon. */
  label: string;
  hasDirectMobile: boolean;
  hasReception: boolean;
  /** Number to present for the direct-mobile route, when the lead has one. */
  mobileNumber: string;
  /** Number to present for the reception/landline route, when the lead has one. */
  receptionNumber: string;
}

export const LABEL_DIRECT_MOBILE = "DIRECT MOBILE \u2014 WhatsApp Ready";
export const LABEL_RECEPTION = "RECEPTION / LANDLINE \u2014 Call Only";
export const LABEL_UNKNOWN = "Contact route not verified";

function tagSet(raw: unknown): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    if (typeof item === "string") out.add(item.trim().toUpperCase());
  }
  return out;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function contactView(lead: ContactSource): ContactView {
  const tags = tagSet(lead.sniper_tags);
  const hasDirectMobile = tags.has("DIRECT_MOBILE");
  const hasReception = tags.has("RECEPTION");
  const phone = text(lead.phone);
  const reception = text(lead.reception_number);
  let kind: ContactKind = "unknown";
  if (hasDirectMobile && hasReception) kind = "both";
  else if (hasDirectMobile) kind = "direct_mobile";
  else if (hasReception) kind = "reception";
  const label =
    kind === "both"
      ? `${LABEL_DIRECT_MOBILE} / ${LABEL_RECEPTION}`
      : kind === "direct_mobile"
        ? LABEL_DIRECT_MOBILE
        : kind === "reception"
          ? LABEL_RECEPTION
          : LABEL_UNKNOWN;
  return {
    kind,
    label,
    hasDirectMobile,
    hasReception,
    mobileNumber: hasDirectMobile ? phone : "",
    // The reception route prefers the dedicated reception number, then the main phone.
    receptionNumber: hasReception ? reception || phone : "",
  };
}

/** Digits-only dialable value for tel: and wa.me links. Returns "" if unusable. */
export function dialDigits(number: string): string {
  const digits = number.replace(/[^\d]/g, "");
  return digits.length >= 6 && digits.length <= 15 ? digits : "";
}

export function telHref(number: string): string {
  const digits = dialDigits(number);
  if (!digits) return "";
  return number.trim().startsWith("+") ? `tel:+${digits}` : `tel:${digits}`;
}

/** WhatsApp is offered only for a backend-classified DIRECT MOBILE number. */
export function whatsappHref(view: ContactView): string {
  if (!view.hasDirectMobile) return "";
  const digits = dialDigits(view.mobileNumber);
  return digits ? `https://wa.me/${digits}` : "";
}
