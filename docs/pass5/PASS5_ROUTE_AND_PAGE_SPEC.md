# Pass 5 Route and Page Specification

Base origin: Worker `PUBLIC_ORIGIN`. The public site and workspace are separate React entries built to `cloudflare_app/public/`.

| Route | Audience | Shell | Purpose and primary actions | API dependencies | Access |
| --- | --- | --- | --- | --- | --- |
| `/` | Public | Site | Landing, public audit form, workflow, FAQ, plans link | `POST /api/audit`, `GET /api/config`, `GET /api/health` | Public |
| `/product` | Public | Site | Product overview | `GET /api/config` (session context) | Public |
| `/how-it-works` | Public | Site | Workflow explanation | `GET /api/config` | Public |
| `/pricing` | Public | Site | Plan comparison and limits | `GET /api/config` | Public |
| `/docs`, `/changelog`, `/status`, `/privacy`, `/terms` | Public | Site | Help, release notes, live checks, legal | `GET /api/health`, `GET /api/config` | Public |
| `/login`, `/signup`, `/verify`, `/device`, `/workspace/device`, `/logout` | Public | Site minimal | Passwordless code/magic link signup and login, device approval, logout | `/api/auth/*` | Public |
| `/workspace` and `/workspace/overview` | Customer | Workspace | Overview: counts, quota, follow-ups, discovery runs | `/api/auth/me`, `/api/leads`, `/api/discovery/jobs`, `/api/providers` | Session; locked rows masked |
| `/workspace/discovery` | Customer | Workspace | Configure and run a discovery job, inspect candidates, save leads | `/api/providers`, `/api/discovery/jobs`, `/api/leads/add-manual` | Session; provider keys or server keys |
| `/workspace/leads` | Customer | Workspace | Filter, sort, saved views, bulk actions, add lead | `/api/leads`, `/api/leads/bulk`, `/api/leads/delete`, `/api/leads/add-manual`, `/api/leads/export` | Session; plan quotas server-side |
| `/workspace/leads/:id` | Customer | Workspace | Lead drawer on direct URL; fetches outside the current page | `/api/leads/:id`, `/api/leads/audit`, `/api/leads/status` | Session; tenant scoped, 404 for foreign ids |
| `/workspace/audits` | Customer | Workspace | Audit table, band filter, re-audit | `/api/leads`, `/api/leads/audit` | Session |
| `/workspace/proof-cards` | Customer | Workspace | Proof Card list and open/copy links | `/api/leads`, Proof Card link `/p/:proofId` | Session |
| `/workspace/tools` | Customer | Workspace | DNC, referrals, webhook test | `/api/dnc`, `/api/referrals`, `/api/leads/test-webhook` | Session |
| `/workspace/connections` | Customer | Workspace | Provider status and browser-provided keys | `/api/providers`, `/api/config` | Session |
| `/workspace/agency` | Agency/customer | Workspace | Agency profile, branches, branch summary | `/api/agency/profile`, `/api/branches/*` | Session; plan/role server-side |
| `/workspace/billing` | Customer | Workspace | Plan, allowance, upgrade request | `/api/auth/me`, `/api/upgrades/mine`, `/api/upgrades/request`, `/api/config` | Session |
| `/workspace/account` | Customer | Workspace | Profile, sessions/devices, security, plan views | `/api/auth/profile`, `/api/auth/device/*`, `/api/auth/me` | Session |
| `/workspace/settings` | Customer | Workspace | Theme, default country, saved views | Browser storage only | Session shell |
| `/p/:proofId` | Public link | Worker HTML | Proof Card, print-friendly, view tracking | Worker renderer, `leads`/`proof_views` | Public with a stable proof ID; no private data |
| `/hq` | Owner | Worker HTML | Owner HQ overview, accounts, triage, config, ops, jobs, rules, diagnostics | `/api/admin/*` | OWNER session plus admin unlock; cloaked 404 otherwise |
| `/admin` | Owner | Worker redirect/cloak | Deliberate secured alias retained from existing infrastructure | `/api/admin/*` | Same as `/hq` |
| `/robots.txt`, `/sitemap.xml`, `/install.sh`, `/install.ps1`, `/manifest.json`, `/assets/*` | Public | Static/Worker | Metadata, installers and built assets | None | Public, cached as configured |

## Access and error behavior
- Owner APIs (`/api/admin/*`) require either a valid admin secret header in trusted provisioning flows or an authenticated OWNER session with an unlocked admin vault; every endpoint is checked server-side.
- Anonymous and customer sessions requesting `/hq` get the cloaked 404 response, not owner HTML.
- Lead detail and re-audit return 404 for a lead owned by another user to avoid cross-tenant disclosure.
- CSRF: state-changing API calls require the configured `PUBLIC_ORIGIN` Origin; failures return `CSRF_REJECTED`.
- Loading, empty, error and permission states use shared `kit.tsx` components (Skeleton, EmptyState, ErrorBanner, Dialog, Banner, Button disabledReason).

## SEO and metadata
- `frontend/index.html`: canonical `/`, robots `index,follow`, OG/Twitter tags, `og:image` `/og-card.png`.
- `frontend/workspace/index.html`: robots `noindex`.
- `/sitemap.xml` lists `/`, `/product`, `/how-it-works`, `/pricing`, `/docs`, `/changelog`, `/status`, `/privacy`, `/terms`.
- `/robots.txt` disallows `/hq`, `/workspace` and `/api/`.

## Verification
- `tests/test_frontend_integration.mjs`: public routes (`/product`, `/how-it-works`, `/pricing` included), workspace routes (`/audits`, `/proof-cards`, `/billing`, `/settings` included), brand SVG assets, build metadata, Worker route config and HQ markup.
- Local browser checks: `/product`, `/how-it-works`, `/pricing`, workspace pages `/leads/6` (drawer), `/audits`, `/discovery`, `/proof-cards`, `/billing`, `/settings` at 1440 px, and `/hq` unlock with Jobs, Rules, Diagnostics tabs, against the local dev server.
