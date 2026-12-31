// Shared primitives (RS-05). Semantic HTML first; every control has a visible
// focus state, an accessible name and a truthful loading/disabled distinction.
import { useEffect, useId, useRef, useState } from "react";
import type { ButtonHTMLAttributes, MouseEventHandler, ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import type { IconName } from "./Icon.tsx";
import { scoreView } from "../lib/score.ts";
import { contactView } from "../lib/contact.ts";
import type { ContactSource } from "../lib/contact.ts";
import { describeError } from "../lib/errors.ts";

export function Button({
  variant = "secondary",
  size,
  loading,
  icon,
  disabledReason,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "lg";
  loading?: boolean;
  icon?: IconName;
  /** Explains WHY the control is disabled (RS-05 3.4). Rendered as a title and a screen-reader note. */
  disabledReason?: string;
}) {
  const cls = ["btn", variant === "primary" ? "btn-primary" : "", variant === "ghost" ? "btn-ghost" : "", variant === "danger" ? "btn-danger" : "", size === "lg" ? "btn-lg" : "", loading ? "btn-loading" : "", className || ""].filter(Boolean).join(" ");
  const off = Boolean(rest.disabled) || Boolean(disabledReason);
  const { disabled: _d, onClick, title, ...others } = rest;
  return (
    <button
      type="button"
      {...others}
      className={cls}
      aria-busy={loading || undefined}
      aria-disabled={off || loading ? true : undefined}
      title={disabledReason || title}
      onClick={(e) => {
        if (off || loading) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    >
      {loading ? <span className="spinner" aria-hidden="true" /> : icon ? <Icon name={icon} /> : null}
      {children}
      {disabledReason ? <span className="sr-only"> ({disabledReason})</span> : null}
    </button>
  );
}

export function IconButton({ icon, label, onClick, className, pressed, disabled }: { icon: IconName; label: string; onClick?: MouseEventHandler<HTMLButtonElement>; className?: string; pressed?: boolean; disabled?: boolean }) {
  return (
    <button type="button" className={`btn btn-ghost btn-icon ${className || ""}`} aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

export function TextField({
  label,
  help,
  error,
  value,
  onChange,
  type = "text",
  required,
  autoComplete,
  inputMode,
  placeholder,
  maxLength,
  disabled,
  readOnly,
  className,
  inputClassName,
  inputRef,
  onBlur,
  hideOptional,
}: {
  label: string;
  hideOptional?: boolean;
  help?: string;
  error?: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  inputMode?: "text" | "numeric" | "email" | "tel" | "url" | "decimal";
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  inputClassName?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  onBlur?: () => void;
}) {
  const id = useId();
  const described = [help ? id + "-h" : "", error ? id + "-e" : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`field ${className || ""}`}>
      <label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true"> *</span> : hideOptional ? null : <span className="muted"> (optional)</span>}
        {required ? <span className="sr-only"> required</span> : null}
      </label>
      <input
        id={id}
        ref={inputRef}
        className={`input ${inputClassName || ""}`}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        required={required}
        autoComplete={autoComplete}
        inputMode={inputMode}
        placeholder={placeholder}
        maxLength={maxLength}
        disabled={disabled}
        readOnly={readOnly}
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        spellCheck={false}
      />
      {help ? <div id={id + "-h"} className="field-help">{help}</div> : null}
      {error ? (
        <div id={id + "-e"} className="field-error" role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}

export function TextArea({ label, value, onChange, help, rows = 4, maxLength, readOnly, className }: { label: string; value: string; onChange?: (v: string) => void; help?: string; rows?: number; maxLength?: number; readOnly?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={`field ${className || ""}`}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} className="textarea" rows={rows} value={value} maxLength={maxLength} readOnly={readOnly} onChange={(e) => onChange?.(e.target.value)} aria-describedby={help ? id + "-h" : undefined} />
      {help ? <div id={id + "-h"} className="field-help">{help}</div> : null}
    </div>
  );
}

export interface Option { value: string; label: string }

/** Accessible custom listbox. No native <select> (RS-01 section 11). */
export function Select({ label, value, options, onChange, disabled, hideLabel, className }: { label: string; value: string; options: readonly Option[]; onChange: (v: string) => void; disabled?: boolean; hideLabel?: boolean; className?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const selected = Math.max(0, options.findIndex((o) => o.value === value));
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const choose = (i: number) => {
    onChange(options[i].value);
    setOpen(false);
    btn.current?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setActive(selected);
      setOpen(true);
      return;
    }
    if (!open) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === "Tab") setOpen(false);
  };
  return (
    <div className={`field ${className || ""}`} ref={root}>
      <span id={id + "-l"} className={hideLabel ? "sr-only" : "field-label"}>{label}</span>
      <div className="select">
        <button ref={btn} type="button" className="select-btn" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={id + "-list"} aria-labelledby={`${id}-l ${id}-b`} aria-activedescendant={open ? `${id}-o${active}` : undefined} disabled={disabled} onClick={() => { setActive(selected); setOpen((o) => !o); }} onKeyDown={onKey}>
          <span id={id + "-b"} className="truncate">{options[selected]?.label ?? ""}</span>
          <Icon name="down" size={16} />
        </button>
        {open ? (
          <ul id={id + "-list"} role="listbox" aria-labelledby={id + "-l"} className="select-list">
            {options.map((o, i) => (
              <li key={o.value} id={`${id}-o${i}`} role="option" aria-selected={i === selected} data-active={i === active} className="select-opt" onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); choose(i); }}>
                <span>{o.label}</span>
                {i === selected ? <Icon name="tick" size={16} /> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

export function Banner({ tone = "info", title, children, actions, role }: { tone?: "info" | "warning" | "critical" | "success"; title?: string; children?: ReactNode; actions?: ReactNode; role?: "alert" | "status" }) {
  const icon: IconName = tone === "critical" ? "alert" : tone === "warning" ? "warn" : tone === "success" ? "check" : "info";
  return (
    <div className={`banner banner-${tone}`} role={role || (tone === "critical" ? "alert" : "status")}>
      <Icon name={icon} />
      <div className="grow">
        {title ? <div className="banner-title">{title}</div> : null}
        {children ? <div className="secondary">{children}</div> : null}
        {actions ? <div className="banner-actions">{actions}</div> : null}
      </div>
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const v = describeError(error);
  const tone = v.kind === "hold" || v.kind === "maintenance" || v.kind === "tier" || v.kind === "feature" || v.kind === "quota" || v.kind === "god_limit" ? "warning" : "critical";
  return (
    <Banner tone={tone} title={v.title} actions={onRetry && v.retryable ? <Button icon="refresh" onClick={onRetry}>Try again</Button> : undefined}>
      {v.details.length ? (
        <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
          {v.details.map((item) => <li key={item}>{item}</li>)}
        </ul>
      ) : v.message}
    </Banner>
  );
}

export function Skeleton({ h = 14, w = "100%" }: { h?: number; w?: number | string }) {
  return <div className="skel" style={{ height: h, width: w }} aria-hidden="true" />;
}

export function EmptyState({ icon = "search", title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function ScoreBadge({ raw, big }: { raw: unknown; big?: boolean }) {
  const v = scoreView(raw);
  const icon: IconName | null = v.band === "critical" ? "warn" : v.band === "amber" ? "alert" : v.band === "green" ? "check" : null;
  return (
    <span className={`score ${big ? "score-big" : ""}`}>
      <span className="score-num" aria-label={v.value === null ? "Score unavailable" : `Friction score ${v.value}`}>{v.value === null ? "-" : Math.round(v.value)}</span>
      <span className={`badge badge-${v.band === "unavailable" ? "neutral" : v.band}`}>
        {icon ? <Icon name={icon} size={16} /> : null}
        {v.label}
      </span>
    </span>
  );
}

export function ContactLabel({ lead }: { lead: ContactSource }) {
  const c = contactView(lead);
  const icon: IconName = c.kind === "verified_whatsapp" || c.kind === "direct_mobile" || c.kind === "both" ? "mobile" : c.kind === "reception" ? "phone" : "info";
  return (
    <span className={`contact contact-${c.kind}`}>
      <Icon name={icon} size={16} />
      <span>{c.label}</span>
    </span>
  );
}

export function CopyButton({ text, label = "Copy", onDone }: { text: string; label?: string; onDone?: (ok: boolean) => void }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = false;
    }
    // "Copied" only after the clipboard API confirmed it; otherwise a selectable fallback is the user's path.
    setState(ok ? "copied" : "failed");
    onDone?.(ok);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2500);
  };
  return (
    <Button icon={state === "copied" ? "tick" : "copy"} onClick={run} aria-live="polite">
      {state === "copied" ? "Copied" : state === "failed" ? "Copy blocked: select the text" : label}
    </Button>
  );
}

/** Traps Tab inside a container while a truly modal surface is open, and restores focus on close. */
export function useModalFocus(ref: React.RefObject<HTMLElement | null>, active: boolean, onEscape?: () => void) {
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!active) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]):not([aria-disabled="true"]),input:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') || []).filter((n) => n.offsetParent !== null || n === document.activeElement);
    const first = focusables()[0];
    (first || el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onEscape) {
        e.stopPropagation();
        onEscape();
      } else if (e.key === "Tab" && el) {
        const list = focusables();
        if (!list.length) return;
        const a = list[0];
        const z = list[list.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
        else if (!el.contains(document.activeElement)) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      returnTo.current?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}

export function Dialog({ title, description, onClose, children, actions, wide, dismissOnScrim = true }: { title: string; description?: string; onClose: () => void; children?: ReactNode; actions?: ReactNode; wide?: boolean; dismissOnScrim?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useModalFocus(ref, true, onClose);
  return (
    <>
      <div className="scrim" onMouseDown={dismissOnScrim ? onClose : undefined} aria-hidden="true" />
      <div ref={ref} className={`dialog ${wide ? "dialog-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={id + "-t"} aria-describedby={description ? id + "-d" : undefined} tabIndex={-1}>
        <div className="row-between">
          <h2 id={id + "-t"}>{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </div>
        {description ? <p id={id + "-d"} className="secondary">{description}</p> : null}
        {children}
        {actions ? <div className="dialog-actions">{actions}</div> : null}
      </div>
    </>
  );
}

/** Destructive or broad actions always state their exact scope (RS-05 19.2). */
export function ConfirmDialog({ title, scope, confirmLabel, busy, error, onConfirm, onClose }: { title: string; scope: ReactNode; confirmLabel: string; busy?: boolean; error?: unknown; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog
      title={title}
      onClose={busy ? () => {} : onClose}
      dismissOnScrim={false}
      actions={
        <>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="danger" loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
        </>
      }
    >
      <div className="secondary">{scope}</div>
      {error ? <ErrorBanner error={error} /> : null}
    </Dialog>
  );
}

export function useMedia(query: string): boolean {
  const [m, setM] = useState(() => (typeof window !== "undefined" ? window.matchMedia(query).matches : false));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return m;
}

export function PageHead({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {children ? <p>{children}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </div>
  );
}
