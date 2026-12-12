// Resolves the overlay root on the daemon host: the plugin setting when set, else ~/.agents/overlays.

import path from "node:path";

export function defaultOverlayRoot(home: string): string {
  return path.join(home, ".agents", "overlays");
}

/** `configured` is the overlayRoot setting; empty means the default. `~/` is expanded. */
export function resolveOverlayRoot(configured: string | undefined, home: string): string {
  const value = (configured ?? "").trim();
  if (!value) return defaultOverlayRoot(home);
  if (value === "~") return home;
  if (value.startsWith("~/")) return path.join(home, value.slice(2));
  // A relative path is returned as given; the registry rejects it with a clear error.
  return path.isAbsolute(value) ? path.normalize(value) : value;
}
