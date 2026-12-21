// Minimal router (no dependency). The public site and auth pages use the site
// root with real paths (history mode). The workspace uses /workspace/* with
// history mode. Both are served by the Worker from the canonical React build.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { MouseEvent, ReactNode } from "react";

export interface Loc {
  path: string;
  search: URLSearchParams;
}

interface RouterApi {
  base: string;
  loc: Loc;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  hrefFor: (to: string) => string;
}

const Ctx = createContext<RouterApi | null>(null);

function joinBase(base: string, to: string): string {
  if (to === "/") return base === "/" ? "/" : base;
  return (base === "/" ? "" : base) + to;
}

function parse(base: string): Loc {
  let raw = window.location.pathname + window.location.search;
  if (base !== "/" && (raw === base || raw.startsWith(base + "/") || raw.startsWith(base + "?"))) {
    raw = raw.slice(base.length) || "/";
  }
  const q = raw.indexOf("?");
  const pathPart = q >= 0 ? raw.slice(0, q) : raw;
  const search = new URLSearchParams(q >= 0 ? raw.slice(q + 1) : "");
  let path = pathPart.startsWith("/") ? pathPart : "/" + pathPart;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return { path, search };
}

export function RouterProvider({ base, children }: { base: string; children: ReactNode }) {
  const [loc, setLoc] = useState<Loc>(() => parse(base));
  useEffect(() => {
    const onChange = () => setLoc(parse(base));
    window.addEventListener("popstate", onChange);
    return () => window.removeEventListener("popstate", onChange);
  }, [base]);
  const hrefFor = useCallback((to: string) => joinBase(base, to), [base]);
  const navigate = useCallback(
    (to: string, opts?: { replace?: boolean }) => {
      const url = joinBase(base, to);
      if (opts?.replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
      setLoc(parse(base));
      window.scrollTo(0, 0);
    },
    [base],
  );
  const value = useMemo(() => ({ base, loc, navigate, hrefFor }), [base, loc, navigate, hrefFor]);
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

/** Canonical site root and workspace base. Cross-shell links are real page loads. */
export const SITE_BASE = "/";
export const APP_BASE = "/workspace";
export const siteHref = (path: string) => (path === "/" ? "/" : path);
export const appHref = (path: string) => `${APP_BASE}${path === "/" ? "" : path}`;
