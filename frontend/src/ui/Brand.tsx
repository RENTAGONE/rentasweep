// RentaSweep brand mark. Geometry and colours are fixed here so the rose R,
// the cyan node and the connecting stroke stay identical everywhere. Colours
// switch with the theme through CSS classes in app.css (dark Abyss / light Pearl).

export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="brand-logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect className="brand-logo-tile" width="64" height="64" rx="16" />
      <rect className="brand-logo-border" x="0.75" y="0.75" width="62.5" height="62.5" rx="15.25" />
      <path className="brand-logo-r" d="M19 47V17h14.5c7.2 0 12 3.9 12 10 0 4.6-2.5 8-6.8 9.4L46.5 47h-9.2L30.8 38H27v9h-8Zm8-16h6.2c2.9 0 4.8-1.5 4.8-4s-1.9-4-4.8-4H27v8Z" />
      <path className="brand-logo-link" d="M38.5 45.8 45.2 56.4" />
      <circle className="brand-logo-node" cx="47.6" cy="48.6" r="5.2" />
    </svg>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className="brand-lockup">
      <BrandMark size={compact ? 28 : 34} />
      <span className="brand-words">
        <span className="brand-word">RentaSweep</span>
        <span className="brand-by">BY RENTAGONE</span>
      </span>
    </span>
  );
}
