# Pass 5 Brand, Logo and Design System

## Source and intent
The owner-supplied logo in the directive is the canonical visual reference: a geometric rose R-shaped mark with internal negative space, a cyan circular node and connected stroke, the "RentaSweep" wordmark, and the "BY RENTAGONE" signature on a dark background. No raster screenshot is used as the production logo. New clean SVG assets preserve that geometry and relationship rather than substituting an older repository mark.

## Asset inventory (`cloudflare_app/public/`)
| Asset | Use | Notes |
| --- | --- | --- |
| `logo-mark.svg` | Dark Abyss symbol | Geometric rose R with cyan node/stroke, dark-surface tuned. |
| `logo-mark-light.svg` | Light Pearl symbol | Same geometry with contrast tuned for light surfaces. |
| `logo-mark-mono.svg` | Single-colour reproduction | For constrained or monochrome contexts. |
| `logo-lockup.svg` | Full lockup for dark surfaces | Symbol plus RentaSweep wordmark and BY RENTAGONE byline. |
| `logo-lockup-light.svg` | Full lockup for light surfaces | Same structure with light-surface ink. |
| `logo.svg` and `icon.svg` | Favicon and generic mark | Replaced with the new geometric mark. |
| `og-card.svg` and regenerated `og-card.png` | Social preview, 1200x630 | Dark Abyss card with mark, wordmark, byline and updated badge layout. |
| `logo.png` (512x512, transparent), `icon-192.png`, `icon-512.png` | PWA and legacy consumers | Regenerated from the new SVG sources with a local rasterizer (sharp); old raster artwork replaced. |
| `manifest.json` | App metadata | Background and theme colours updated to `#151218`. |

## Integration points
- Public header and footer (`SiteShell.tsx`), auth pages through the shared site shell.
- Workspace shell sidebar/top bar (`AppShell.tsx`, `ui/Brand.tsx`: `BrandMark`, `BrandLockup`).
- Owner HQ header (`hq.html`, `/logo-mark.svg`).
- Favicon and Apple touch icon (`frontend/index.html`), workspace HTML title metadata.
- Social preview metadata in `frontend/index.html`.

## Palette and tokens (`frontend/src/styles/tokens.css`, `app.css`)
- Abyss dark theme remains default: surface ladder starts at `#151218`, no pure black.
- Pearl light theme retained with matching tokens.
- Accent moved to a mature rose family: dark `--accent: #d95c8a`, hover `#e5729d`, active `#c74f7c`, focus/text `#f08fb8`; brand rose `#e0608c` and brand cyan `#5cc8d6`.
- `data-accent="rose"` is set on the built HTML. No neon pink and no raw underlined cyan links were added.
- Appended Pass 5 styles for the brand lockup, command palette, site page sections and responsive behavior, built on existing tokens and primitives (buttons, inputs, tables, dialogs, drawers, toasts, badges, skeletons, empty and error states).

## Before/after summary
- Before: `logo.png`, `icon-192.png`, `icon-512.png`, `og-card.png`, `logo.svg` and `icon.svg` used older generic artwork; accent default was brighter pink; site pages and the command palette did not exist.
- After: mark, lockup, mono and light variants come from one geometric source; raster outputs and the OG card are regenerated; shipped pages use the new lockup and tokens.

## Verification and limits
- Visual inspection in this environment: rendered `og-card.png`, `logo.png`, `icon-192.png` were read as images; the OG badge text overlap was found and fixed, then re-rendered. The landing page at a narrow viewport was visually inspected and showed the new mark in the header.
- Not visually verified: every page in both themes, desktop full-page screenshots, print Proof Card, and a side-by-side comparison against the original uploaded bitmap outside this environment. The owner should review brand recognition visually.
