# Frontend verification harness (MOCKED backend)

Browser checks for the Phase 1 frontend. They run the real React UI against `mock.mjs`, a small stand-in API.
**A pass here proves UI behaviour against the documented contract. It is not proof against the real Worker or D1.**

```
cd frontend && npm ci            # provides react, esbuild (via vite)
cd ../tools/frontend_verify
node build.mjs                   # verification bundle (esbuild), writes ./next, site.html, workspace.html
node mock.mjs &                  # mock API + static server on :8899
python3 e2e.py                   # needs: pip install playwright && playwright install chromium
```

Env overrides: `ESBUILD_MODULE`, `NODE_MODULES_DIR`, `FRONTEND_DIR`. Screenshots go to `./shots`.
The scenario switch `/__mock/scenario?v={json}` drives states such as hold, maintenance, no payment rails and network failure.
