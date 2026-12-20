// Payment rail presentation (owner decision D6): only rails that the runtime
// configuration reports as configured are shown. Never blank, never invented.

import type { PaymentRail, PublicConfig } from "../api/types.ts";

export interface VisibleRail {
  name: string;
  account: string;
  note: string;
  currency: string;
}

export function visibleRails(config: PublicConfig | null): VisibleRail[] {
  if (!config || config.ok !== true || config.payments_enabled === false) return [];
  const rails: PaymentRail[] = Array.isArray(config.payment_rails) ? config.payment_rails : [];
  const out: VisibleRail[] = [];
  for (const rail of rails) {
    const account = String(rail.account || rail.number || "").trim();
    if (rail.configured !== true || rail.enabled === false || !account || !rail.name) continue;
    out.push({ name: String(rail.name), account, note: String(rail.note || ""), currency: String(rail.currency || "") });
  }
  return out;
}

export function priceFor(config: PublicConfig | null, plan: "PRO" | "AGENCY"): string {
  const value = config?.prices?.[plan];
  return typeof value === "string" ? value : "";
}
