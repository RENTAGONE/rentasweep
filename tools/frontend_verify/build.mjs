// Verification-only bundle (esbuild). The shipped build is `npm run build` (Vite). Output goes to ./next, ./site.html, ./workspace.html
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
const { build } = await import(process.env.ESBUILD_MODULE || "esbuild");
const FRONT = process.env.FRONTEND_DIR || resolve(dirname(fileURLToPath(import.meta.url)), "../../frontend");
import { writeFileSync, mkdirSync, rmSync, readFileSync } from "node:fs";
rmSync("next", { recursive: true, force: true }); mkdirSync("next", { recursive: true });
await build({
  entryPoints: { site: FRONT + "/src/site.tsx", workspace: FRONT + "/src/workspace.tsx" },
  bundle: true, outdir: "next", format: "esm", jsx: "automatic", target: "es2020", minify: false, sourcemap: false,
  nodePaths: [process.env.NODE_MODULES_DIR || FRONT + "/node_modules"], loader: { ".css": "css" }, logLevel: "info", define: { "process.env.NODE_ENV": '"production"' },
});
for (const [name, file] of [["site", "index.html"], ["workspace", "workspace/index.html"]]) {
  let html = readFileSync(FRONT + "/" + file, "utf8");
  html = html.replace(/<script type="module" src="[^"]+"><\/script>/, `<link rel="stylesheet" href="/next/${name}.css"><script type="module" src="/next/${name}.js"></script>`);
  writeFileSync(name + ".html", html);
}
