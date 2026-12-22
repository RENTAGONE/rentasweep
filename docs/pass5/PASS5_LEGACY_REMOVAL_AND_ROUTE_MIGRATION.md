# Pass 5 Legacy Removal and Route Migration

Pass 4 already removed `legacy_frontend/`, old HTML pages and `lists.js`. Pass 5 verified the removal and defined the final route surface without restoring any old experience.

## Removed or retired
| Route / path | Status | Reason |
| --- | --- | --- |
| `/next`, `/next/*`, `/app`, `/app.html` | 404 (retired in Pass 4) | Old frontend shells; verified still absent by the integration test. |
| `/login.html`, `/workspace.html`, `/docs.html`, `/verify.html`, `/status.html`, `/privacy.html`, `/terms.html`, `/changelog.html` | 404 | Legacy static pages. |
| `public/lists.js` | 404 | Retired legacy script. |
| `legacy_frontend/` directory | Absent | Removed in Pass 4; test confirms absence. |

## Retained infrastructure (not pages)
- `/hq`, `/hq.html`, `/admin`, `/admin.html` owner-only surfaces and `/api/admin/*`.
- `/p/:proofId` Proof Card renderer.
- `/api/*`, `/install.sh`, `/install.ps1`, `/install.bat`, `/robots.txt`, `/sitemap.xml`, `/manifest.json`, `/ui.js`, `/styles.css`, `/sw.js`, service worker assets, favicon/icon/OG assets.

## Added or expanded in Pass 5
- Public React routes `/product`, `/how-it-works`, `/pricing` added to `PUBLIC_APP_ROUTES`, Worker route handling, `wrangler.toml` and `wrangler.staging.toml` `run_worker_first`, sitemap, header/footer navigation and the dev server path set.
- Workspace React routes `/workspace/audits`, `/workspace/proof-cards`, `/workspace/billing`, `/workspace/settings` added in `WorkspaceApp.tsx` and workspace navigation.
- `/workspace/leads/:id` deep link now loads the lead by id even outside the current page.
- Owner HQ markup updated in `public/hq.html` with the logo mark and Jobs, Rules, Diagnostics tabs; regenerated into `src/html_assets.js` with `tools/build_html_assets.py`.
- Local dev server path set updated so `/product`, `/how-it-works`, `/pricing` are handled by the Worker route logic during local testing.

## Route conflict resolution
- `/product`, `/how-it-works`, `/pricing` were not present before; no old route was reused for different content.
- `/admin` remains a secured alias to the owner console as allowed by the directive; there is no second admin experience.
- No obsolete React components were left behind: removed route entries were not retained as dead code; the new pages live in `features/site/Pages.tsx` and dedicated workspace components.

## Data migration compatibility
- Schema additions are additive: `ALTER TABLE leads ADD COLUMN tags_json TEXT DEFAULT '[]'` and `audit_history_json TEXT DEFAULT '[]'`. Existing rows read as empty arrays. No destructive migration.
- The schema statement for new databases includes the same columns.

## Verification
- `tests/test_frontend_integration.mjs` checks retired URLs return the branded 404 with no redirect, active public HTML is only `index.html`, `workspace/index.html`, `hq.html`, `404.html`, and both TOML files route the required paths through the Worker.
- `tests/test_pass5.mjs` checks HQ cloaking, asset availability and embedded HQ script compilation.
