// Capability resolution (RS-07 section 6). The server is authoritative; the UI
// only decides what to OFFER. Unknown capability means unavailable.

import type { Me, PublicConfig } from "../api/types.ts";

export interface Capabilities {
  /** True once /api/auth/me has resolved. While false, show neutral placeholders. */
  known: boolean;
  plan: string;
  role: string;
  onHold: boolean;
  suspended: boolean;
  exportLeads: boolean;
  webhooks: boolean;
  huntOwner: boolean;
  cliSync: boolean;
  proofBranding: boolean;
  webDiscovery: boolean;
  cliHandoff: boolean;
  audits: boolean;
  proofCards: boolean;
  socialProof: boolean;
  scheduledRuns: boolean;
  branchesFeature: boolean;
  leadFilters: boolean;
  leadSort: boolean;
  referrals: boolean;
  payments: boolean;
  /** Basic agency/branch surface (summary, mint, agency profile). */
  manageBranches: boolean;
  maxDevices: number | null;
}

export const UNKNOWN_CAPABILITIES: Capabilities = {
  known: false,
  plan: "",
  role: "",
  onHold: false,
  suspended: false,
  exportLeads: false,
  webhooks: false,
  huntOwner: false,
  cliSync: false,
  proofBranding: false,
  webDiscovery: false,
  cliHandoff: false,
  audits: false,
  proofCards: false,
  socialProof: false,
  scheduledRuns: false,
  branchesFeature: false,
  leadFilters: false,
  leadSort: false,
  referrals: false,
  payments: false,
  manageBranches: false,
  maxDevices: null,
};

export function resolveCapabilities(me: Me | null, config: PublicConfig | null): Capabilities {
  if (!me) return UNKNOWN_CAPABILITIES;
  const caps = me.capabilities;
  const f = caps?.features;
  const status = String(me.status || "").toLowerCase();
  const paymentsOn = f?.payments === true && config?.payments_enabled !== false && config !== null && config.ok === true;
  return {
    known: true,
    plan: String(caps?.plan || me.plan || ""),
    role: String(me.role || ""),
    onHold: status === "hold",
    suspended: status === "suspended",
    exportLeads: f?.export === true,
    webhooks: f?.webhooks === true,
    huntOwner: f?.hunt_owner === true,
    cliSync: f?.cli_sync === true,
    proofBranding: f?.proof_branding === true,
    webDiscovery: f?.web_discovery === true,
    cliHandoff: f?.cli_handoff === true,
    audits: f?.audits === true,
    proofCards: f?.proof_cards === true,
    socialProof: f?.social_proof === true,
    scheduledRuns: f?.scheduled_runs === true,
    branchesFeature: f?.branches === true,
    leadFilters: f?.lead_filters === true,
    leadSort: f?.lead_sort === true,
    referrals: f?.referrals === true,
    payments: paymentsOn,
    manageBranches: caps?.branch_management === true,
    maxDevices: typeof caps?.max_devices === "number" ? caps.max_devices : null,
  };
}
