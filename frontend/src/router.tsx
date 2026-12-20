// Minimal router (no dependency). Two modes because the existing Worker serves
// /workspace/* as a history-mode shell, while the new public/auth pages live at
// /next/ and use the hash (the Worker only serves /next and /next/ as an entry).
// Moving public routes to real paths needs an explicit Worker routing approval.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { MouseEvent, ReactNode } from "react";

export type RouterMode = "history" | "hash";

export interface Loc {
  path: string;
  search: URLSearchParams;
}

interface RouterApi {
  mode: RouterMode;
  base: string;
  loc: Loc;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  hrefFor: (to: string) => string;
}

const Ctx = createContext<RouterApi | null>(null);

function parse(mode: RouterMode, base: string): Loc {
  let raw: string;
  if (mode === "hash") {
    raw = window.location.hash.replace(/^#/, "") || "/";
  } else {
    raw = window.location.pathname + window.location.search;
    if (raw === base || raw.startsWith(base + "/") || raw.startsWith(base + "?")) raw = raw.slice(base.length) || "/";
  }
  const q = raw.indexOf("?");
  const pathPart = q >= 0 ? raw.slice(0, q) : raw;
  const search = new URLSearchParams(q >= 0 ? raw.slice(q + 1) : "");
  let path = pathPart.startsWith("/") ? pathPart : "/" + pathPart;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return { path, search };
}

export function RouterProvider({ mode, base, children }: { mode: RouterMode; base: string; children: ReactNode }) {
  const [loc, setLoc] = useState<Loc>(() => parse(mode, base));
  useEffect(() => {
    const onChange = () => setLoc(parse(mode, base));
    window.addEventListener(mode === "hash" ? "hashchange" : "popstate", onChange);
    return () => window.removeEventListener(mode === "hash" ? "hashchange" : "popstate", onChange);
  }, [mode, base]);
  const hrefFor = useCallback(
    (to: string) => (mode === "hash" ? `${window.location.pathname}#${to}` : base + (to === "/" ? "" : to)),
    [mode, base],
  );
  const navigate = useCallback(
    (to: string, opts?: { replace?: boolean }) => {
      if (mode === "hash") {
        if (opts?.replace) window.history.replaceState(null, "", `${window.location.pathname}#${to}`);
        else window.location.hash = to;
        setLoc(parse(mode, base));
        return;
      }
      const url = base + (to === "/" ? "" : to);
      if (opts?.replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
      setLoc(parse(mode, base));
      window.scrollTo(0, 0);
    },
    [mode, base],
  );
  const value = useMemo(() => ({ mode, base, loc, navigate, hrefFor }), [mode, base, loc, navigate, hrefFor]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRouter(): RouterApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("RouterProvider missing");
  return v;
}

export function Link({ to, children, className, ariaCurrent, onNavigate, ...rest }: { to: string; children: ReactNode; className?: string; ariaCurrent?: "page" | undefined; onNavigate?: () => void } & Record<string, unknown>) {
  const { navigate, hrefFor } = useRouter();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
    onNavigate?.();
  };
  return (
    <a href={hrefFor(to)} className={className} aria-current={ariaCurrent} onClick={onClick} {...rest}>
      {children}
    </a>
  );
}

/** Where each shell lives. Cross-shell links are real page loads. */
export const SITE_BASE = "/next/";
export const APP_BASE = "/workspace";
export const siteHref = (path: string) => `${SITE_BASE}#${path}`;
export const appHref = (path: string) => `${APP_BASE}${path === "/" ? "" : path}`;
export const LEGACY_ROUTES = { login: "/login", workspace: "/workspace" } as const;
