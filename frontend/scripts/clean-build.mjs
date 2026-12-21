// Remove only the React build outputs in cloudflare_app/public before a build.
// Worker-served files (hq.html, 404.html, ui.js, styles.css, icons, manifest)
// must stay in place.
import { rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pub = resolve(here, "..", "..", "cloudflare_app", "public");
for (const rel of ["assets", "next", "workspace", "index.html"]) {
  rmSync(join(pub, rel), { recursive: true, force: true });
}
