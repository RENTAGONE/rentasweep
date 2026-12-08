import os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
errors = []

# 1. BUILD_STATE.md all VERIFIED_PASS
state = open(os.path.join(ROOT, "BUILD_STATE.md")).read()
for i in range(1, 13):
    if f"## Cycle {i}" in state:
        # find status
        idx = state.find(f"## Cycle {i}")
        chunk = state[idx:idx+200]
        if "VERIFIED_PASS" not in chunk:
            errors.append(f"Cycle {i} not VERIFIED_PASS")

# 2. Zero em/en dashes
for dirpath, _, files in os.walk(ROOT):
    if "node_modules" in dirpath or ".git" in dirpath:
        continue
    for f in files:
        if f == "final_audit.py":
            continue
        if f.endswith((".html", ".css", ".js", ".py", ".kt", ".xml", ".yml", ".yaml", ".md", ".toml", ".kts", ".pro")):
            p = os.path.join(dirpath, f)
            try:
                text = open(p, encoding="utf-8", errors="ignore").read()
            except Exception:
                continue
            if "\u2014" in text or "\u2013" in text:
                errors.append(f"em/en dash in {p}")

# 3. No TODO/pass stubs in Kotlin/Python
for dirpath, _, files in os.walk(ROOT):
    if "node_modules" in dirpath or ".git" in dirpath:
        continue
    for f in files:
        if f == "final_audit.py":
            continue
        if f.endswith((".kt", ".py")):
            p = os.path.join(dirpath, f)
            try:
                text = open(p, encoding="utf-8", errors="ignore").read()
            except Exception:
                continue
            prev = ""
            for line in text.splitlines():
                s = line.strip()
                if "TODO" in s:
                    errors.append(f"stub in {p}: {s[:60]}")
                if s == "pass" and not prev.strip().startswith("except") and not prev.strip().endswith(":"):
                    errors.append(f"bare pass in {p}: {s[:60]}")
                prev = line

print("Errors:", len(errors))
for e in errors[:20]:
    print(" -", e)
sys.exit(1 if errors else 0)
