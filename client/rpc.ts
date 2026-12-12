// Query hooks over the plugin RPCs. The daemon is authoritative for discovery, validation and
// composition; the app never reads the daemon's filesystem.

import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { listOverlaysRpc, listRolesRpc, previewCompositionRpc, providerSupportRpc } from "../shared/contracts.ts";

export function useRoles() {
  const listRoles = useRpc(listRolesRpc);
  return useQuery({ queryKey: ["northconn", "roles"], queryFn: () => listRoles({}), staleTime: Infinity });
}

export function useOverlays(enabled: boolean) {
  const listOverlays = useRpc(listOverlaysRpc);
  return useQuery({ queryKey: ["northconn", "overlays"], queryFn: () => listOverlays({}), enabled, staleTime: 0 });
}

export function usePreview(role: string | null, overlays: readonly string[], enabled: boolean) {
  const preview = useRpc(previewCompositionRpc);
  return useQuery({
    queryKey: ["northconn", "preview", role, ...overlays],
    queryFn: () => preview({ role, overlays: [...overlays], includeText: true }),
    enabled,
    staleTime: 0,
  });
}

/** Whether NorthConn instructions reach agents on `provider`; idle while no provider is known. */
export function useProviderSupport(provider: string | null) {
  const support = useRpc(providerSupportRpc);
  return useQuery({
    queryKey: ["northconn", "provider", provider],
    queryFn: () => support({ provider: provider ?? "" }),
    enabled: Boolean(provider),
    staleTime: 30_000,
  });
}
