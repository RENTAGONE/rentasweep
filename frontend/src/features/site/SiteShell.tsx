import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link, appHref, siteHref, useRouter } from "../../router.tsx";
import { useSession } from "../../state/session.tsx";
import { Button, IconButton } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import type { IconName } from "../../ui/Icon.tsx";
import { readTheme, saveTheme } from "../../lib/theme.ts";
import type { Theme } from "../../lib/theme.ts";
import { BrandLockup, BrandMark } from "../../ui/Brand.tsx";
import { SUPPORT_EMAIL } from "./content.ts";

export function Brand({ to }: { to?: string }) {
  const inner = <BrandLockup />;
  return to ? <Link to={to} className="brand" aria-label="RentaSweep home">{inner}</Link> : <span className="brand">{inner}</span>;
}

type ViewTransitionDoc = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void> };
};

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  const timer = useRef<number | null>(null);
  useEffect(() => {
    const sync = () => setTheme(readTheme());
    window.addEventListener("rs-theme-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("rs-theme-change", sync);
      window.removeEventListener("storage", sync);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);
  const next: Theme = theme === "dark" ? "light" : "dark";
  const swap = (e: React.MouseEvent<HTMLButtonElement>) => {
    const root = document.documentElement;
    const apply = () => {
      saveTheme(next);
      setTheme(next);
      window.dispatchEvent(new CustomEvent("rs-theme-change"));
    };
    const doc = document as ViewTransitionDoc;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || reduce) {
      // Fallback: short colour cross-fade on every surface.
      root.classList.add("theme-swap");
      apply();
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => root.classList.remove("theme-swap"), 460);
      return;
    }
    // View Transitions: the new theme lifts up like a page turning, with no circle.
    const transition = doc.startViewTransition(apply);
    transition.ready
      .then(() => {
        root.animate(
          { clipPath: ["inset(100% 0 0 0 round 22px 22px 0 0)", "inset(0% 0 0 0 round 0px 0px 0 0)"] },
          { duration: 560, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" }
        );
        root.animate(
          { opacity: [1, 0.82], transform: ["scale(1)", "scale(0.992)"] },
          { duration: 560, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-old(root)" }
        );
      })
      .catch(() => { /* transition skipped: the theme already applied */ });
  };
  return (
    <IconButton
      icon={theme === "dark" ? "sun" : "moon"}
      label={theme === "dark" ? "Switch to light theme (Pearl)" : "Switch to dark theme (Abyss)"}
      className="theme-toggle"
      onClick={swap}
    />
  );
}

const MENU_LINKS: { to: string; label: string; hint: string; icon: IconName }[] = [
  { to: "/product", label: "Product", hint: "What RentaSweep does", icon: "dashboard" },
  { to: "/how-it-works", label: "How it works", hint: "From search to proof", icon: "activity" },
  { to: "/pricing", label: "Pricing", hint: "Plans and lead capacity", icon: "card" },
  { to: "/cli", label: "Command line", hint: "Install, pair and sweep", icon: "terminal" },
  { to: "/docs", label: "Docs", hint: "Setup and commands", icon: "book" },
];

export function SiteShell({ children, minimal }: { children: ReactNode; minimal?: boolean }) {
  const { status, me, config } = useSession();
  const { loc } = useRouter();
  const canLogin = config?.email_auth_enabled !== false;
  const supportEmail = config?.support_email || SUPPORT_EMAIL;
  const [open, setOpen] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => { setOpen(false); }, [loc.path]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); menuBtn.current?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open]);
  // No flash of contradictory signed-in / signed-out controls while the session resolves.
  const auth =
    status === "loading" ? (
      <span aria-hidden="true" style={{ width: 168, height: 36 }} />
    ) : status === "authed" ? (
      <>
        <span className="muted small truncate" style={{ maxWidth: 180 }} title={me?.email}>{me?.email}</span>
        <a className="btn btn-primary" href={appHref("/overview")}>Open workspace</a>
      </>
    ) : (
      <>
        {canLogin ? <Link to="/login" className="btn btn-ghost">Log in</Link> : null}
        {canLogin ? <Link to="/signup" className="btn btn-primary">Create account</Link> : null}
      </>
    );
  return (
    <div className={`site${open ? " menu-open" : ""}`}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="pub-head">
        <div className="pub-head-in">
          <Brand to="/" />
          {minimal ? null : (
            <nav className="pub-nav" aria-label="Primary">
              <div className="pub-nav-desktop">
                {MENU_LINKS.map((l) => <Link key={l.to} to={l.to} className="link" ariaCurrent={loc.path === l.to ? "page" : undefined}>{l.label}</Link>)}
              </div>
            </nav>
          )}
          <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
            <div className="pub-nav-desktop">{auth}</div>
            <ThemeToggle />
            <button ref={menuBtn} type="button" className="btn btn-ghost btn-icon pub-menu-btn" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="pub-mobile" onClick={() => setOpen((o) => !o)}>
              <Icon name={open ? "close" : "menu"} />
            </button>
          </div>
        </div>
        {open ? (
          <nav id="pub-mobile" className="pub-mobile-nav" aria-label="Mobile">
            <span className="site-m-label">Explore</span>
            {MENU_LINKS.map((l) => (
              <Link key={l.to} to={l.to} className="site-m-link" ariaCurrent={loc.path === l.to ? "page" : undefined} onNavigate={() => setOpen(false)}>
                <Icon name={l.icon} />
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span>{l.label}</span>
                  <span className="small muted" style={{ fontWeight: 500 }}>{l.hint}</span>
                </span>
                <Icon name="right" size={16} />
              </Link>
            ))}
            <div className="site-m-actions">
              {status === "authed" ? (
                <a href={appHref("/overview")} className="btn btn-primary">Open workspace</a>
              ) : status === "anon" || status === "error" ? (
                <>
                  {canLogin ? <Link to="/login" className="btn" onNavigate={() => setOpen(false)}>Log in</Link> : null}
                  {canLogin ? <Link to="/signup" className="btn btn-primary" onNavigate={() => setOpen(false)}>Create account</Link> : null}
                </>
              ) : null}
            </div>
            <p className="site-m-note small secondary">Questions? Email <a href={`mailto:${supportEmail}`}>{supportEmail}</a></p>
            <div className="site-m-foot">
              <Link to="/changelog" onNavigate={() => setOpen(false)}>Changelog</Link>
              <Link to="/status" onNavigate={() => setOpen(false)}>Status</Link>
              <Link to="/privacy" onNavigate={() => setOpen(false)}>Privacy</Link>
              <Link to="/terms" onNavigate={() => setOpen(false)}>Terms</Link>
              <Link to="/refund" onNavigate={() => setOpen(false)}>Refunds</Link>
              <Link to="/cookies" onNavigate={() => setOpen(false)}>Cookies</Link>
            </div>
          </nav>
        ) : null}
      </header>
      <main id="main" tabIndex={-1}>{children}</main>
      <footer className="pub-foot">
        <div className="pub-foot-in">
          <div className="foot-brand">
            <span className="brand brand-foot"><BrandMark size={30} /><span className="brand-words"><span className="brand-word">RentaSweep</span><span className="brand-by">BY RENTAGONE</span></span></span>
            <p className="small secondary">Find businesses with weak websites, audit the public page, and keep every lead and follow-up in one workspace.</p>
          </div>
          <div className="foot-cols">
            <div className="foot-col">
              <h3>Product</h3>
              <Link to="/product">Product</Link>
              <Link to="/how-it-works">How it works</Link>
              <Link to="/pricing">Pricing</Link>
              <Link to="/cli">CLI</Link>
              <Link to="/docs">Docs</Link>
            </div>
            <div className="foot-col">
              <h3>More</h3>
              <Link to="/changelog">Changelog</Link>
              <Link to="/status">Status</Link>
              {status === "authed" ? <a href={appHref("/overview")}>Open workspace</a> : <Link to="/login">Log in</Link>}
              {status === "authed" || !canLogin ? null : <Link to="/signup">Create account</Link>}
            </div>
            <div className="foot-col">
              <h3>Legal</h3>
              <Link to="/privacy">Privacy</Link>
              <Link to="/terms">Terms</Link>
              <Link to="/refund">Refunds</Link>
              <Link to="/cookies">Cookies</Link>
            </div>
            <div className="foot-col">
              <h3>Support</h3>
              <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
            </div>
          </div>
        </div>
        <div className="pub-foot-bar">
          <span>© {new Date().getFullYear()} RENTAGONE</span>
          <span>Built for people who send proof, not pitch.</span>
        </div>
      </footer>
    </div>
  );
}

export { Button, siteHref };
