import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Canonical build: the public React site is served from the site root and the
// React workspace from /workspace/*. Output goes directly into the Worker
// public folder with content-hashed assets under /assets/. emptyOutDir stays
// false so shared files (hq.html, 404.html, icons, manifest, legacy ui.js and
// styles.css used by /hq) are not deleted; scripts/clean-build.mjs removes
// only the previous React outputs before each build.
export default defineConfig({
  base: "/",
  plugins: [react()],
  build: {
    outDir: resolve(__dirname, "../cloudflare_app/public"),
    emptyOutDir: false,
    target: "es2020",
    sourcemap: false,
    rollupOptions: {
      input: {
        site: resolve(__dirname, "index.html"),
        workspace: resolve(__dirname, "workspace/index.html"),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8787",
      "/verify": "http://localhost:8787",
      "/p": "http://localhost:8787",
    },
  },
});
