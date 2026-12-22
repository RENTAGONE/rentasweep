import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "../../router.tsx";
import { Dialog } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";
import { readTheme, saveTheme } from "../../lib/theme.ts";

interface Item {
  id: string;
  label: string;
  hint: string;
  icon: IconName;
  keywords: string;
  run: () => void;
}

export function CommandPalette({ open, onClose, onNavigate }: { open: boolean; onClose: () => void; onNavigate: (to: string) => void }) {
  const { navigate } = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const pages: [string, string, IconName, string][] = [
    ["/overview", "Overview", "dashboard", "home start"],
    ["/discovery", "Discovery", "search", "find businesses search"],
    ["/leads", "Leads", "users", "list pipeline contacts"],
    ["/audits", "Audits", "scan", "scores findings friction websites"],
    ["/proof-cards", "Proof Cards", "proof", "share proof links views"],
    ["/tools", "Tools", "tools", "dnc do not contact referrals webhook"],
    ["/connections", "Connections", "webhook", "providers serper serpapi keys"],
    ["/agency", "Agency", "building", "branches profile"],
    ["/billing", "Billing", "card", "plan upgrade payment usage"],
    ["/account", "Account", "user", "profile devices security"],
    ["/settings", "Settings", "settings", "theme preferences saved views"],
  ];

  const items = useMemo<Item[]>(() => {
    const nav: Item[] = pages.map(([to, label, icon, keywords]) => ({
      id: to, label, hint: `Go to ${label}`, icon,
      keywords: `${label} ${keywords} ${to}`.toLowerCase(),
      run: () => { onClose(); onNavigate(to); navigate(to); },
    }));
    nav.push({
      id: "theme", label: "Switch theme", hint: "Abyss (dark) or Pearl (light)", icon: "sun",
      keywords: "theme dark light abyss pearl appearance",
      run: () => {
        saveTheme(readTheme() === "dark" ? "light" : "dark");
        onClose();
        window.dispatchEvent(new CustomEvent("rs-theme-change"));
      },
    });
    nav.push({
      id: "docs", label: "Open docs", hint: "Setup and command reference", icon: "book",
      keywords: "docs help install cli guide documentation",
      run: () => { onClose(); window.location.assign("/docs"); },
    });
    return nav;
  }, [navigate, onClose, onNavigate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => q.split(/\s+/).every((word) => i.keywords.includes(word)));
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 30);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [open]);
  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  if (!open) return null;
  const run = (item: Item | undefined) => { if (item) item.run(); };
  return (
    <Dialog title="Command palette" description="Type to find a page or action. Use arrow keys and Enter." onClose={onClose}>
      <input
        ref={inputRef}
        className="input"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search pages and actions"
        aria-label="Search pages and actions"
        role="combobox"
        aria-expanded="true"
        aria-controls="cmdk-list"
        aria-activedescendant={filtered[active] ? `cmdk-${filtered[active].id}` : undefined}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(filtered.length - 1, a + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          else if (e.key === "Enter") { e.preventDefault(); run(filtered[active]); }
        }}
      />
      <div id="cmdk-list" ref={listRef} role="listbox" aria-label="Commands" className="cmdk-list">
        {filtered.length === 0 ? <p className="small muted" style={{ padding: 12 }}>No matching page or action.</p> : filtered.map((item, idx) => (
          <button
            key={item.id}
            id={`cmdk-${item.id}`}
            type="button"
            role="option"
            aria-selected={idx === active}
            data-idx={idx}
            className={`cmdk-item ${idx === active ? "is-active" : ""}`}
            onMouseEnter={() => setActive(idx)}
            onClick={() => run(item)}
          >
            <Icon name={item.icon} />
            <span className="grow"><span className="cmdk-label">{item.label}</span><span className="cmdk-hint">{item.hint}</span></span>
            {idx === active ? <span className="small muted">Enter</span> : null}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
