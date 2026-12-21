# Brand Asset Manifest

These are the only public brand assets in the source tree. They contain no test captures, screenshots, or generated bloat. The source SVGs had embedded C2PA metadata; the metadata block and the unused `xmlns:c2pa` namespace attribute were removed so the files stay small and clean.

| File | Location | Format / size | Use |
| --- | --- | --- | --- |
| `logo.svg` | `cloudflare_app/public/logo.svg` | SVG, 212 bytes | Square brand mark on dark `#0F131B` with rose `#FF2E8B` strokes |
| `logo-lockup.svg` | `cloudflare_app/public/logo-lockup.svg` | SVG, 330 bytes | Horizontal brand lockup |
| `icon.svg` | `cloudflare_app/public/icon.svg` | SVG, 212 bytes | Favicon and scalable PWA icon |
| `icon-192.png` | `cloudflare_app/public/icon-192.png` | PNG 192x192 | PWA manifest icon |
| `icon-512.png` | `cloudflare_app/public/icon-512.png` | PNG 512x512 | PWA manifest icon |
| `logo.png` | `cloudflare_app/public/logo.png` | PNG | Raster logo for the owner console, 404 page and Proof Cards |
| `og-card.svg` | `cloudflare_app/public/og-card.svg` | SVG 1200x630, 419 bytes | Source for the social card |
| `og-card.png` | `cloudflare_app/public/og-card.png` | PNG 1200x630, 20 KB | Open Graph and Twitter card image |

## Usage rules

- Copy: brand name "RentaSweep"; tagline "Find what a business website is losing." Do not add claims that the product cannot prove.
- Colors: Dark Abyss `#080A0F`, surface `#0F131B`, rose accent `#FF2E8B`, paper text `#FFFFFF` / `#EEF1F6`.
- Do not add non-brand images to `cloudflare_app/public/`. Screenshots and UI captures must stay out of the repository and release archive.
- `og-card.png` was rendered from `og-card.svg` with headless Chromium at 1200x630 and checked visually. Regenerate it from the SVG if the card changes.
- The canonical public page at `/` declares `/og-card.png` for Open Graph and Twitter, `/icon.svg` as favicon, and `/manifest.json` for PWA install.
- The workspace HTML in `frontend/workspace/index.html` (built to `cloudflare_app/public/workspace/index.html`) stays `noindex`; only the canonical public site `/` is indexable.

## Metadata checklist

- Canonical public `/`: `robots=index,follow`, description, Open Graph title/description/type/image, Twitter card/title/description/image, canonical `/`, favicon, manifest. Retired `/next*` paths return the branded 404.
- Workspace and owner console: `noindex` (workspace HTML) or cloaked (HQ, owner session required).
- `cloudflare_app/public/manifest.json` lists `/icon.svg`, `/icon-192.png`, and `/icon-512.png`, with `start_url: /workspace` and dark theme colors.
