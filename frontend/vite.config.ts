import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Output stays under /next/ in the Worker public folder so the legacy landing
// page and workspace remain untouched (owner decisions D1 and D4). Files are
// content-hashed, so a rebuilt frontend never serves stale assets, and the
// entry HTML is served by the Worker, not cached by the service worker.
export default defineConfig({
  base: "/next/",
  plugins: [react()],
  build: {
    outDir: resolve(__dirname, "../cloudflare_app/public/next"),
    emptyOutDir: true,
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
