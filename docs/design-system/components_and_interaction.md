# Components and Interaction Rules

Source of shared controls: `frontend/src/ui/kit.tsx`, `Icon.tsx`, `state/toast.tsx`, and `styles/app.css`.

## 1. Buttons

Variants: primary (one main action per region), secondary/default (important supporting action), ghost/tertiary (cancel, docs, low emphasis), danger (destructive actions only), icon-only (compact, needs accessible name and tooltip/title).

Sizes: xs 28 px compact table/toolbar, sm 32 px dense secondary, md 36 px default app control, lg 40 px main forms/prominent app action, xl 44 px public CTA/touch. Do not force one size everywhere.

States: hover, focus-visible ring, active, disabled, loading. Loading prevents duplicate submission and keeps the label meaningful ("Requesting code", "Adding and auditing"). Disabled actions that need a reason use `disabledReason` or explanatory text. Do not use a button for navigation when a link is correct. Do not show success before the server confirms. Buttons that do nothing are defects.

## 2. Inputs and forms

Every input has a visible label, optional purposeful placeholder/help, validation, error state, focus state, disabled state, and accessible association. Do not use placeholder as label. Do not clear fields after a failed request. Validate URL structure and protocol, numbers and bounds, email shape, required fields, max lengths. Preserve input when read-only or on hold; explain why the action is disabled. Forms are organized by task; helper text explains format or consequence. Search fields use `role="search"` container and debounce only where supported.

## 3. Badges and status

Semantic states: success, warning/critical, neutral, pending, locked, unavailable. Never use color alone; pair with text and icon where helpful. Score badges use bands: Critical 70-100, Amber 40-69, Green below 40. Missing score shows Unavailable, never a fake value. Locked rows show lock icon and teaser text. Same state uses the same color across pages.

## 4. Cards and panels

Panel types: standard, flush table panel, metric/stat, warning/info banner, empty state, interactive lead card on mobile. Every card must carry information or a coherent action. Do not wrap every paragraph in a card. Do not add hover/glow unless the whole card is clickable.

## 5. Tables and data density

- Leads table at 900 px and wider: select checkbox, business (name link + host/zone), Conversion Friction Score badge, contact route label, status badge, follow-up. Row click opens drawer unless click is on a control.
- Numbers/scores use tabular numerals. Long domains/names truncate or wrap safely. Horizontal overflow is contained in `.table-wrap`; page-level overflow must be zero.
- Sorting and filters reflect actual server parameters. Pagination preserves filters; changing a filter resets page to first. Empty filtered result explains recovery and offers Clear filters.
- Mobile below 900 px uses lead cards, not a squeezed desktop table. Bulk selection stays limited to visible rows.
- Loading uses skeleton rows with status region. Error uses banner with retry. Empty uses `EmptyState` with real next action.

## 6. Drawers and dialogs

- Lead drawer: desktop 1100 px and wider is non-modal complementary panel; smaller screens are modal dialog. Focus moves to heading, Escape closes, focus returns to opener. Mobile traps focus. Body scroll stays inside panel.
- Add lead, confirm, upgrade, and error dialogs use shared `Dialog`/`ConfirmDialog`: title, description/scope, clear close button, backdrop handling, Escape close when not busy, focus trap, no background interaction, no content hidden behind fixed footer.
- Confirmation scope states exactly which records and fields change and whether action is irreversible. Destructive bulk actions require confirmation.

## 7. Notifications and toasts

Success, info, warning, critical banners and transient toasts explain what happened. Errors give a next step when known. No stack traces or internal error text. Toasts confirm completed server actions only. Banners for page-level outcomes can be dismissed. Important errors remain inline and are not toast-only. Do not offer undo unless real.

## 8. Navigation and shells

- Public shell: brand, Docs, Changelog, Status, theme toggle, auth controls, mobile menu at 899 px and below; footer with legal links. Signed-in state shows email and Open workspace.
- Auth shell: minimal header, card centered, skip link, theme toggle.
- Workspace shell: left rail at desktop with brand, visible plan routes, docs; top bar with theme toggle and account menu; bottom mobile nav matching visible routes. Active route uses `aria-current="page"`.
- Visibility follows server capabilities: Agency hidden unless branch management is allowed; webhooks hidden unless allowed; login link hidden when email auth is off. Hidden UI is not authorization.
- Every route sets a meaningful document title. Unknown workspace route shows a clear not-found page with a link back. Signed-out workspace redirects to login with a safe return path.
- Public Proof Card has its own standalone shell rendered by the Worker.

## 9. Feedback and accessibility checkpoints

- Skip link reaches main content; focus ring visible; keyboard can open/close drawer, dialog, menu, mobile nav.
- Forms announce errors with role alert; status messages use role status/live regions.
- Icon buttons have accessible names; brand link name matches visible text.
- Contrast and axe checks pass on key pages (landing, login, workspace overview, leads, drawer, tools, account, agency, docs, Proof Card).
- Test actual rendered pages in a browser. A passing unit test is not a visual check.
