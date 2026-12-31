// Theme preference uses the existing client mechanism: localStorage key
// "rs_theme" with values "dark" | "light" (same key as the legacy frontend).
// Default is Abyss (dark), not the OS setting, per RS-03 3.3. No backend sync.
export type Theme = "dark" | "light";
const KEY = "rs_theme";

export function readTheme(): Theme {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: Theme): void {
  applyTheme(theme);
  try {
    window.localStorage.setItem(KEY, theme);
  } catch {
    /* storage unavailable: the choice applies for this page view only */
  }
}

type ViewTransitionDoc = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void> };
};

let swapTimer: number | null = null;

// Pixel dissolve theme switch. The new theme is revealed in square pixels that
// pop in one after another (View Transitions snapshot + stepped clip-path
// path). Browsers without View Transitions get the short colour cross-fade.
export function switchTheme(next: Theme): void {
  const root = document.documentElement;
  const apply = () => {
    saveTheme(next);
    window.dispatchEvent(new CustomEvent("rs-theme-change"));
  };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const doc = document as ViewTransitionDoc;
  if (!doc.startViewTransition || reduce) {
    root.classList.add("theme-swap");
    apply();
    if (swapTimer !== null) window.clearTimeout(swapTimer);
    swapTimer = window.setTimeout(() => root.classList.remove("theme-swap"), 460);
    return;
  }
  const transition = doc.startViewTransition(apply);
  transition.ready
    .then(() => {
      const width = Math.max(1, window.innerWidth);
      const height = Math.max(1, window.innerHeight);
      const cell = Math.max(24, Math.round(Math.sqrt((width * height) / 420)));
      const cols = Math.ceil(width / cell) + 1;
      const rows = Math.ceil(height / cell) + 1;
      const steps = 12;
      const blocks: { x: number; y: number; at: number }[] = [];
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          // Mix a left to right wave with random order so it reads as pixels.
          const wave = (col / cols) * 0.55 + (row / rows) * 0.45;
          const order = Math.random() * 0.62 + wave * 0.38;
          blocks.push({ x: col * cell, y: row * cell, at: Math.min(steps, Math.floor(order * (steps + 1))) });
        }
      }
      const keyframes: Keyframe[] = [];
      for (let step = 0; step <= steps; step += 1) {
        let path = "";
        for (const block of blocks) {
          if (block.at <= step) path += `M${block.x} ${block.y}h${cell}v${cell}h${-cell}z`;
          else path += `M${block.x} ${block.y}h0v0h0z`;
        }
        keyframes.push({ clipPath: `path("${path}")`, offset: step / steps, easing: "steps(1, end)" });
      }
      root.animate(keyframes, { duration: 560, fill: "none", pseudoElement: "::view-transition-new(root)" });
    })
    .catch(() => { /* transition skipped: the theme already applied */ });
}
