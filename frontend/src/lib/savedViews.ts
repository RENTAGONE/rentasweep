// Saved lead views live in this browser only. They store a named filter query
// so a user can return to a working list. Nothing is sent to the server.
import type { LeadQuery } from "./filters.ts";
import { EMPTY_QUERY, queryFromParams, queryToParams } from "./filters.ts";

export interface SavedView {
  name: string;
  query: LeadQuery;
  savedAt: string;
}

const KEY = "rs_saved_views";

export function loadSavedViews(): SavedView[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v) => v && typeof v.name === "string" && typeof v.qs === "string")
      .map((v) => ({ name: v.name.slice(0, 60), query: { ...EMPTY_QUERY, ...queryFromParams(new URLSearchParams(v.qs)) }, savedAt: String(v.savedAt || "") }))
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function saveView(name: string, query: LeadQuery): SavedView[] {
  const clean = name.trim().slice(0, 60);
  if (!clean) return loadSavedViews();
  const next = loadSavedViews().filter((v) => v.name !== clean);
  next.unshift({ name: clean, query: { ...query, page: 0 }, savedAt: new Date().toISOString() });
  const trimmed = next.slice(0, 12);
  write(trimmed);
  return trimmed;
}

export function deleteSavedView(name: string): SavedView[] {
  const next = loadSavedViews().filter((v) => v.name !== name);
  write(next);
  return next;
}

function write(views: SavedView[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(views.map((v) => ({ name: v.name, qs: queryToParams({ ...v.query, page: 0 }).toString(), savedAt: v.savedAt }))));
  } catch { /* local-only storage; the workspace still works without it */ }
}
