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
