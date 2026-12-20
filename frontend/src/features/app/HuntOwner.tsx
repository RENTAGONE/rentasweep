import { useState } from "react";
import { huntOwner } from "../../api/endpoints.ts";
import type { Lead } from "../../api/types.ts";
import { safeExternalUrl } from "../../lib/safeUrl.ts";
import { Button, ErrorBanner } from "../../ui/kit.tsx";

type Candidate = { name?: string; title?: string; url?: string; confidence?: number | string };

/** Shown only when the server capability allows it (caps.huntOwner). */
export function HuntOwner({ lead, readOnly }: { lead: Lead; readOnly: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const site = safeExternalUrl(lead.website);
  const run = async () => {
    if (busy || !site) return;
    setBusy(true);
    setError(null);
    try {
      const res = await huntOwner(lead.id, site);
      setCandidates(Array.isArray(res.candidates) ? res.candidates : []);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack-sm">
      <p className="small muted">Looks for possible decision makers on the lead's website. Results are suggestions, and the confidence shown is the server's, not independently verified.</p>
      <div><Button loading={busy} disabled={readOnly} disabledReason={!site ? "This lead has no website to search." : undefined} onClick={() => void run()}>Find decision maker</Button></div>
      {error ? <ErrorBanner error={error} /> : null}
      {candidates && candidates.length === 0 ? <p className="small muted">No candidates were returned.</p> : null}
      {candidates && candidates.length > 0 ? (
        <ul className="leak-list">
          {candidates.map((c, i) => {
            const link = safeExternalUrl(c.url);
            return (
              <li key={i} className="leak">
                <div style={{ fontWeight: 600 }}>{c.name || "Unnamed"}</div>
                {c.title ? <div className="small secondary">{c.title}</div> : null}
                {c.confidence !== undefined ? <div className="small muted">Confidence (as returned): {String(c.confidence)}</div> : null}
                {link ? <a className="small wrap-any" href={link} target="_blank" rel="noopener noreferrer">{link}</a> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
