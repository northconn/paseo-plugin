// The NorthConn controls in the native agent composer.
//
// - Role: a native Select (None, or one of the built-in roles) with the role descriptions.
// - Overlays: an Action that opens a modal to select, order and preview local overlays.
//
// Both write one metadata key (METADATA_KEY), which Paseo sends when the draft agent is created
// and stores on the agent. Provider, model and profile controls are untouched, so changing them
// does not reset the selection. In a running agent's composer the selection is read-only: the
// Role control shows the stored configuration and opens the same modal without editing.
//
// When a selection is made on a provider that is not verified to deliver NorthConn instructions,
// the Overlays control and the modal say so before the agent is created (the daemon refuses it).

import { type PluginComposerItemProps, useComposer } from "@getpaseo/plugin/client";
import { Action, Select, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useState } from "react";
import { configurationValue, METADATA_KEY, readSelection } from "../shared/contracts.ts";
import { NorthConnModal } from "./northconn-modal.tsx";
import { useProviderSupport, useRoles } from "./rpc.ts";

const NONE = "none";

function useSelectionWriter() {
  const composer = useComposer();
  const toast = useToast();
  return useCallback(
    async (role: string | null, overlays: readonly string[]) => {
      try {
        await composer.setMetadata({ [METADATA_KEY]: configurationValue(role, overlays) });
      } catch (error) {
        toast.error(`NorthConn: ${String((error as Error)?.message ?? error)}`);
        throw error;
      }
    },
    [composer, toast],
  );
}

export function RoleItem(props: PluginComposerItemProps) {
  const composer = useComposer();
  const roles = useRoles();
  const write = useSelectionWriter();
  const [open, setOpen] = useState(false);
  const selection = readSelection(composer.agent.metadata);

  if (composer.context === "agent") {
    if (!selection.role && selection.overlays.length === 0 && !selection.error) return null;
    const roleLabel = roles.data?.roles.find((r) => r.name === selection.role)?.label ?? selection.role ?? "No role";
    const title = selection.error
      ? "NorthConn: invalid configuration"
      : `NorthConn: ${roleLabel}${selection.overlays.length ? ` + ${selection.overlays.length} overlay${selection.overlays.length === 1 ? "" : "s"}` : ""}`;
    return (
      <>
        <Action title={title} icon="UserCog" onPress={() => setOpen(true)} />
        <NorthConnModal {...props} open={open} onClose={() => setOpen(false)} readOnly />
      </>
    );
  }

  const options = [
    { value: NONE, label: "No role", description: "The agent gets no NorthConn role instructions." },
    ...(roles.data?.roles ?? []).map((role) => ({ value: role.name, label: role.label, description: role.description })),
  ];
  // Keep a stored role visible even before the role list loads or if it is unknown.
  if (selection.role && !options.some((o) => o.value === selection.role)) {
    options.push({ value: selection.role, label: selection.role, description: "Not available in this plugin version." });
  }
  return (
    <Select
      title="NorthConn role"
      icon="UserCog"
      value={selection.role ?? NONE}
      options={options}
      disabled={roles.isError}
      onValueChange={({ value }) => write(value === NONE ? null : value, selection.overlays)}
    />
  );
}

export function OverlaysItem(props: PluginComposerItemProps) {
  const composer = useComposer();
  const [open, setOpen] = useState(false);
  const selection = readSelection(composer.agent.metadata);
  const configured = Boolean(selection.role) || selection.overlays.length > 0;
  const support = useProviderSupport(composer.context === "agent" || !configured ? null : composer.agent.provider);
  if (composer.context === "agent") return null;
  const count = selection.overlays.length;
  const unsupported = configured && support.data?.supported === false;
  const title = `${count ? `Overlays · ${count}` : "Overlays"}${unsupported ? " · not supported by this provider" : ""}`;
  return (
    <>
      <Action title={title} icon={unsupported ? "TriangleAlert" : "Layers"} onPress={() => setOpen(true)} />
      <NorthConnModal {...props} open={open} onClose={() => setOpen(false)} readOnly={false} />
    </>
  );
}
