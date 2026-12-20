// Conversion Friction Score presentation rules (RS-01 section 6, RS-03 11.2).
// Polarity: a HIGHER score means MORE friction, which is WORSE.
// Bands: Critical 70-100, Amber 40-69, Green 0-39.
// The score is only ever read from the API. It is never calculated here.

export type ScoreBand = "critical" | "amber" | "green" | "unavailable";

export interface ScoreView {
  band: ScoreBand;
  /** Text label that always accompanies the number (never colour alone). */
  label: string;
  /** Validated numeric score, or null when the value is missing or invalid. */
  value: number | null;
}

export const SCORE_CRITICAL_MIN = 70;
export const SCORE_AMBER_MIN = 40;

export function readScore(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  // Out-of-range values are reported as unavailable, never clamped silently.
  if (n < 0 || n > 100) return null;
  return n;
}

export function scoreView(raw: unknown): ScoreView {
  const value = readScore(raw);
  if (value === null) return { band: "unavailable", label: "Score unavailable", value: null };
  if (value >= SCORE_CRITICAL_MIN) return { band: "critical", label: "Critical", value };
  if (value >= SCORE_AMBER_MIN) return { band: "amber", label: "Amber", value };
  return { band: "green", label: "Green", value };
}

export const SCORE_POLARITY_NOTE = "Higher score means more conversion friction, which is worse.";

export function scoreSummary(raw: unknown): string {
  const view = scoreView(raw);
  if (view.value === null) return view.label;
  return `Conversion Friction Score ${view.value} out of 100, ${view.label}. ${SCORE_POLARITY_NOTE}`;
}
