// Normalises audit findings from the fields the Worker actually returns.
// GET /api/leads may send money_leaks / defect_codes arrays, or JSON strings
// in defect_flags_json / payload_json. Missing or malformed data yields [].
import type { Lead, MoneyLeak } from "../api/types.ts";

function parseJsonish(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const text = raw.trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function codeText(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function leadFindings(lead: Lead): { leaks: MoneyLeak[]; codes: string[] } {
  const raw = lead as unknown as Record<string, unknown>;
  const leaks: MoneyLeak[] = [];
  const codes: string[] = [];
  const seenLeaks = new Set<string>();

  const addCode = (code: unknown) => {
    const text = codeText(code);
    if (text && !codes.includes(text)) codes.push(text);
  };
  const addLeaks = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (typeof item === "string") {
        const code = codeText(item);
        if (!code) continue;
        addCode(code);
        if (!seenLeaks.has(code)) {
          seenLeaks.add(code);
          leaks.push({ code });
        }
        continue;
      }
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const code = codeText(obj.code) || codeText(obj.id);
      const label = codeText(obj.label) || codeText(obj.title);
      if (code) addCode(code);
      const key = (code || label || JSON.stringify(obj)).toLowerCase();
      if (seenLeaks.has(key)) continue;
      seenLeaks.add(key);
      leaks.push({
        code: code || undefined,
        label: label || undefined,
        detail: codeText(obj.detail) || codeText(obj.description) || codeText(obj.summary) || undefined,
        impact: typeof obj.impact === "string" || typeof obj.impact === "number" ? obj.impact : undefined,
      });
    }
  };

  addLeaks(lead.money_leaks);
  if (Array.isArray(lead.defect_codes)) lead.defect_codes.forEach(addCode);

  const flagSource = raw.defect_flags !== undefined ? raw.defect_flags : parseJsonish(raw.defect_flags_json);
  addLeaks(flagSource);

  const payload = parseJsonish(raw.payload_json);
  if (payload && typeof payload === "object") {
    const p = payload as Record<string, unknown>;
    addLeaks(p.money_leaks);
    if (Array.isArray(p.defect_codes)) p.defect_codes.forEach(addCode);
    addLeaks(p.defect_flags);
  }

  // Codes alone still render as findings.
  for (const code of codes) {
    if (!leaks.some((l) => codeText(l.code) === code)) leaks.push({ code });
  }

  return { leaks, codes };
}
