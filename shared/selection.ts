// Pure helpers for the ordered overlay selection.

import { MAX_OVERLAYS } from "./contracts.ts";

export function addOverlay(selection: readonly string[], id: string): string[] {
  if (selection.includes(id) || selection.length >= MAX_OVERLAYS) return [...selection];
  return [...selection, id];
}

export function removeOverlay(selection: readonly string[], id: string): string[] {
  return selection.filter((item) => item !== id);
}

/** Moves `id` one place up (-1) or down (+1); out-of-range moves leave the order unchanged. */
export function moveOverlay(selection: readonly string[], id: string, direction: -1 | 1): string[] {
  const next = [...selection];
  const from = next.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
