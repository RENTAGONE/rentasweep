import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, appHref, siteHref, useRouter } from "../../router.tsx";
import { useSession } from "../../state/session.tsx";
import { Button, IconButton } from "../../ui/kit.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { readTheme, saveTheme } from "../../lib/theme.ts";
import type { Theme } from "../../lib/theme.ts";
import { BrandLockup, BrandMark } from "../../ui/Brand.tsx";

export function Brand({ to }: { to?: string }) {
  const inner = <BrandLockup />;
  return to ? <Link to={to} className="brand" aria-label="RentaSweep home">{inner}</Link> : <span className="brand">{inner}</span>;
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => readTheme());
  useEffect(() => {
    const sync = () => setTheme(readTheme());
    window.addEventListener("rs-theme-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("rs-theme-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <IconButton
      icon={theme === "dark" ? "sun" : "moon"}
      label={theme === "dark" ? "Switch to light theme (Pearl)" : "Switch to dark theme (Abyss)"}
      onClick={() => {
        saveTheme(next);
        setTheme(next);
        window.dispatchEvent(new CustomEvent("rs-theme-change"));
      }}
    />
  );
}

export function SiteShell({ children, minimal }: { children: ReactNode; minimal?: boolean }) {
  const { status, me, config } = useSession();
  const { loc } = useRouter();
  const canLogin = config?.email_auth_enabled !== false;
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [loc.path]);
  const links = [
    { to: "/product", label: "Product" },
    { to: "/how-it-works", label: "How it works" },
    { to: "/pricing", label: "Pricing" },
    { to: "/cli", label: "CLI" },
    { to: "/docs", label: "Docs" },
  ];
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
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="pub-head">
        <div className="pub-head-in">
          <Brand to="/" />
          {minimal ? null : (
            <nav className="pub-nav" aria-label="Primary">
              <div className="pub-nav-desktop">
                {links.map((l) => <Link key={l.to} to={l.to} className="link">{l.label}</Link>)}
              </div>
            </nav>
          )}
          <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
            <div className="pub-nav-desktop">{auth}</div>
            <ThemeToggle />
            <button type="button" className="btn btn-ghost btn-icon pub-menu-btn" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="pub-mobile" onClick={() => setOpen((o) => !o)}>
              <Icon name={open ? "close" : "menu"} />
            </button>
          </div>
        </div>
        {open ? (
          <nav id="pub-mobile" className="pub-mobile-nav" aria-label="Mobile">
            {links.map((l) => <Link key={l.to} to={l.to}>{l.label}</Link>)}
            {status === "authed" ? (
              <a href={appHref("/overview")}>Open workspace</a>
            ) : status === "anon" || status === "error" ? (
              <>
                {canLogin ? <Link to="/login">Log in</Link> : null}
                {canLogin ? <Link to="/signup">Create account</Link> : null}
              </>
            ) : null}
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
          </div>
        </div>
        <div className="pub-foot-bar">
          <span>© {new Date().getFullYear()} RENTAGONE</span>
          {config?.support_email ? <a href={`mailto:${config.support_email}`}>{config.support_email}</a> : null}
        </div>
      </footer>
    </>
  );
}

export { Button, siteHref };
