// Contact route classification (Pass 5 conservative phone states).
// Classification comes ONLY from backend-supplied evidence: the backend tags
// DIRECT_MOBILE, RECEPTION and WHATSAPP_VERIFIED, plus phone_type. Nothing is
// inferred from number shape. A mobile number alone does NOT prove WhatsApp.
//
// States:
// 1. Verified WhatsApp-capable contact  -> WHATSAPP_VERIFIED tag + mobile number
// 2. Mobile number found, WhatsApp unverified -> DIRECT_MOBILE tag without WHATSAPP_VERIFIED
// 3. Reception/landline                 -> RECEPTION tag or fixed-line phone_type
// 4. Unclassified/uncertain             -> no evidence

export type ContactKind = "verified_whatsapp" | "direct_mobile" | "reception" | "both" | "unknown";

export interface ContactSource {
  sniper_tags?: unknown;
  phone?: unknown;
  reception_number?: unknown;
  secondary_phone?: unknown;
  email?: unknown;
  phone_type?: unknown;
  phone_state?: unknown;
}

export interface ContactView {
  kind: ContactKind;
  /** Visible label. Always shown as text next to any icon. */
  label: string;
  hasDirectMobile: boolean;
  hasReception: boolean;
  /** True only when the backend supplied verified WhatsApp evidence. */
  whatsappVerified: boolean;
  /** Number to present for the direct-mobile route, when the lead has one. */
  mobileNumber: string;
  /** Number to present for the reception/landline route, when the lead has one. */
  receptionNumber: string;
}

export const LABEL_VERIFIED_WHATSAPP = "VERIFIED WHATSAPP: WhatsApp Ready";
// Two separate facts: a mobile number exists, and WhatsApp is not verified.
// Do not merge them into one phrase that looks like a WhatsApp status badge.
export const LABEL_DIRECT_MOBILE = "Mobile number found | WhatsApp: unverified";
export const LABEL_RECEPTION = "RECEPTION / LANDLINE: Call Only";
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
  const phoneType = text(lead.phone_type).toUpperCase();
  const hasDirectMobile = tags.has("DIRECT_MOBILE") || phoneType === "MOBILE";
  const hasReception = tags.has("RECEPTION") || phoneType === "FIXED_LINE" || phoneType === "TOLL_FREE" || Boolean(text(lead.reception_number));
  const whatsappVerified = tags.has("WHATSAPP_VERIFIED") && hasDirectMobile;
  const phone = text(lead.phone);
  const reception = text(lead.reception_number);

  let kind: ContactKind = "unknown";
  if (whatsappVerified) kind = hasReception ? "both" : "verified_whatsapp";
  else if (hasDirectMobile && hasReception) kind = "both";
  else if (hasDirectMobile) kind = "direct_mobile";
  else if (hasReception) kind = "reception";

  const mobileLabel = whatsappVerified ? LABEL_VERIFIED_WHATSAPP : LABEL_DIRECT_MOBILE;
  let label = LABEL_UNKNOWN;
  if (kind === "both") label = `${whatsappVerified ? mobileLabel : mobileLabel} / ${LABEL_RECEPTION}`;
  else if (kind !== "unknown") label = kind === "reception" ? LABEL_RECEPTION : mobileLabel;
  else if (text(lead.phone_state)) label = LABEL_UNKNOWN;

  return {
    kind,
    label,
    hasDirectMobile,
    hasReception,
    whatsappVerified,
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

/**
 * WhatsApp is offered only when the backend verified a WhatsApp contact from
 * page evidence. A plain mobile number never gets a wa.me link.
 */
export function whatsappHref(view: ContactView): string {
  if (!view.whatsappVerified) return "";
  const digits = dialDigits(view.mobileNumber);
  return digits ? `https://wa.me/${digits}` : "";
}
