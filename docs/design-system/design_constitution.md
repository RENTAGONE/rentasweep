# Design Constitution

## 1. Identity and tone

RentaSweep is a professional B2B SaaS product for finding businesses with website friction, auditing them, and tracking outreach. The interface must be calm, dense where useful, and honest. It must not look like a decorative template or an unfinished developer demo.

Visual direction:
- Default theme: dark "Abyss".
- Secondary theme: light "Pearl". Both themes map to the same semantic roles.
- Mature rose/pink accent with layered neutral surfaces.
- Clear hierarchy, readable typography, controlled density, minimal decoration.

Avoid pure black everywhere, neon pink floods, random cyan links, excessive gradients, glowing borders, glasmorphism, decorative cards without information, huge empty dashboard areas, random icon styles, excessive animation, and oversized marketing type inside the app.

## 2. Surface ladder

Use a deliberate 60/30/10 composition: dominant page background, secondary panels/navigation, then accent for attention. This is a guideline, not an exact per-page quota.

Define and consume semantic tokens from `frontend/src/styles/tokens.css`:
- Background: `--bg` and app/panel/input levels.
- Navigation/rail: rail surface.
- Panels and elevated surfaces: panel and raised roles.
- Interactive states: hover, active, selected, disabled.
- Borders and dividers: subtle and strong border roles.
- Text: primary, secondary, muted, inverse.
- Status: positive, warning, critical, info, neutral.
- Accent: primary accent and on-accent text.
- Overlay/scrim and focus ring.
- Chart/preview surfaces if used.

Do not introduce raw hex values in components when a token exists. If a new role is needed, add a semantic token in both themes and document it here or in the token file.

## 3. Typography

- Use one consistent UI font stack with readable fallbacks. Use a monospace stack for code, CLI commands, IDs, and terminal output.
- Use tabular numerals for scores, metrics, prices, counters, and quota values.
- Hierarchy: display for public marketing only; page title; section title; card title; body; supporting text; label; table text; metadata; numeric metric; code.
- Do not make every heading bold and oversized. Prefer weight and spacing over many font sizes.
- Do not use text below the small supporting size. Keep line lengths readable (about 70 characters for prose). Prevent critical numbers and actions from wrapping unpredictably.
- Do not rely on font size alone for hierarchy; pair it with spacing and surface changes.

## 4. Spacing and layout

Use a consistent scale for page padding, section gaps, component gaps, forms, table cells, card padding, dialogs, navigation, and mobile spacing. Related items stay together; unrelated sections get visible separation. Dense operational pages should not waste space. Touch targets on mobile are at least 44 px where practical. Avoid arbitrary spacing values when the token scale provides one.

Breakpoints in practice: 900 px for workspace table-to-card switch and public nav collapse below 900 px (menu at 899 px and below), 1100 px for desktop drawer versus modal drawer, 1440 px desktop reference. Test 360, 390, 768, 1024, 1280, 1440.

## 5. Radius, elevation, and borders

Use a controlled radius system: small radius for inputs/buttons, medium for cards/panels, large for dialogs/drawers, pill only for compact status badges or chips. Do not mix sharp, rounded, and pill shapes randomly. Elevation communicates hierarchy (drawer, dialog, menu popover), not decoration. Cards do not glow or hover by default.

## 6. Motion

Motion exists for state transitions, drawer/dialog entry, loading, and small feedback. Durations are short (about 120-220 ms). Respect `prefers-reduced-motion`; smooth scroll must become instant. Avoid bounce, parallax, constant movement, and animation that delays an action.

## 7. Iconography

Use one icon set through `frontend/src/ui/Icon.tsx` with consistent stroke weight and sizes. Decorative icons are `aria-hidden`; icon-only controls have an accessible label and clear tooltip/title where useful. Do not mix emoji, random SVGs, and icon fonts.

## 8. Design acceptance

A UI change is complete only when it uses tokens, has all states, works at required widths, passes keyboard and axe checks, keeps text truthful, and matches the component rules in `docs/design-system/components_and_interaction.md`.
