// The NorthConn modal: overlays (select, order, refresh, problems) and the effective preview.
// Read-only in a running agent's composer.

import { type PluginComposerItemProps, useComposer } from "@getpaseo/plugin/client";
import { Loading, Modal, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { configurationValue, MAX_OVERLAYS, METADATA_KEY, readSelection } from "../shared/contracts.ts";
import { addOverlay, moveOverlay, removeOverlay } from "../shared/selection.ts";
import { useOverlays, usePreview, useRoles, useProviderSupport } from "./rpc.ts";

type Theme = PluginComposerItemProps["theme"];

function useStyles(theme: Theme) {
  return useMemo(() => {
    const base = theme.fontSize?.base ?? 14;
    const sm = theme.fontSize?.sm ?? 12;
    return {
      heading: { color: theme.colors.foreground, fontSize: theme.fontSize?.lg ?? 16, fontWeight: "600" as const },
      text: { color: theme.colors.foreground, fontSize: base },
      muted: { color: theme.colors.foregroundMuted, fontSize: sm },
      danger: { color: theme.colors.statusDanger, fontSize: sm },
      warning: { color: theme.colors.statusWarning, fontSize: sm },
      row: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
      },
      button: {
        paddingVertical: 4,
        paddingHorizontal: 8,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.border,
      },
      buttonText: { color: theme.colors.foreground, fontSize: sm },
      code: {
        color: theme.colors.foreground,
        fontSize: theme.fontSize?.code ?? sm,
        fontFamily: "monospace",
        backgroundColor: theme.colors.surface1,
        padding: 10,
        borderRadius: 8,
      },
    };
  }, [theme]);
}

type Styles = ReturnType<typeof useStyles>;

function SmallButton({ label, onPress, disabled, styles, hint }: { label: string; onPress(): void; disabled?: boolean; styles: Styles; hint: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled ? { opacity: 0.4 } : null]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function Section({ title, children, styles, trailing }: { title: string; children: ReactNode; styles: Styles; trailing?: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={styles.heading}>{title}</Text>
        {trailing}
      </View>
      {children}
    </View>
  );
}

export function NorthConnModal({
  theme,
  open,
  onClose,
  readOnly,
}: PluginComposerItemProps & { open: boolean; onClose(): void; readOnly: boolean }) {
  const composer = useComposer();
  const toast = useToast();
  const styles = useStyles(theme);
  const queryClient = useQueryClient();
  const selection = readSelection(composer.agent.metadata);
  const roles = useRoles();
  const overlays = useOverlays(open);
  const [showPreview, setShowPreview] = useState(false);
  const preview = usePreview(selection.role, selection.overlays, open && showPreview);

  const write = useCallback(
    (next: string[]) => {
      composer.setMetadata({ [METADATA_KEY]: configurationValue(selection.role, next) }).catch((error: unknown) => {
        toast.error(`NorthConn: ${String((error as Error)?.message ?? error)}`);
      });
    },
    [composer, selection.role, toast],
  );

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["northconn"] });
  }, [queryClient]);

  const byName = new Map((overlays.data?.overlays ?? []).map((o) => [o.name, o]));
  const available = (overlays.data?.overlays ?? []).filter((o) => !selection.overlays.includes(o.name));
  const roleLabel = roles.data?.roles.find((r) => r.name === selection.role)?.label ?? selection.role;
  const provider = composer.agent.provider;
  const configured = Boolean(selection.role) || selection.overlays.length > 0;
  const support = useProviderSupport(open && configured ? provider : null);

  return (
    <Modal title="NorthConn agent configuration" open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <Modal.Content>
        <View style={{ gap: 20 }}>
          {selection.error ? <Text style={styles.danger}>{selection.error}</Text> : null}
          {configured && support.data?.message ? (
            <Text style={styles.danger}>
              {readOnly ? support.data.message : `${support.data.message} The agent will not be created with this selection.`}
            </Text>
          ) : null}
          <Text style={styles.muted}>
            Role: {roleLabel ?? "none"}. {readOnly ? "Chosen when the agent was created; it cannot be changed here." : "Choose the role with the NorthConn role control in the composer."}
          </Text>

          <Section
            title="Selected overlays"
            styles={styles}
            trailing={<SmallButton label="Refresh" hint="Reload overlays from the host" onPress={refresh} styles={styles} />}
          >
            {selection.overlays.length === 0 ? <Text style={styles.muted}>No overlays selected.</Text> : null}
            {selection.overlays.map((id, index) => {
              const info = byName.get(id);
              const missing = overlays.isSuccess && !info;
              return (
                <View key={id} style={styles.row}>
                  <Text style={styles.muted}>{index + 1}.</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.text}>{info?.label ?? id}</Text>
                    {missing ? (
                      <Text style={styles.danger}>Not available on this host: agents with this overlay will not start.</Text>
                    ) : (
                      <Text style={styles.muted}>{info?.description ?? id}</Text>
                    )}
                  </View>
                  {readOnly ? null : (
                    <>
                      <SmallButton label="↑" hint={`Move ${id} up`} disabled={index === 0} onPress={() => write(moveOverlay(selection.overlays, id, -1))} styles={styles} />
                      <SmallButton label="↓" hint={`Move ${id} down`} disabled={index === selection.overlays.length - 1} onPress={() => write(moveOverlay(selection.overlays, id, 1))} styles={styles} />
                      <SmallButton label="Remove" hint={`Remove ${id}`} onPress={() => write(removeOverlay(selection.overlays, id))} styles={styles} />
                    </>
                  )}
                </View>
              );
            })}
          </Section>

          {readOnly ? null : (
            <Section title="Available overlays" styles={styles}>
              {overlays.isPending ? <Loading /> : null}
              {overlays.isError ? (
                <View style={{ gap: 6 }}>
                  <Text style={styles.danger}>Could not load overlays from the host: {String(overlays.error?.message ?? overlays.error)}</Text>
                  <SmallButton label="Retry" hint="Retry loading overlays" onPress={refresh} styles={styles} />
                </View>
              ) : null}
              {overlays.data && !overlays.data.rootExists && overlays.data.issues.length === 0 ? (
                <Text style={styles.muted}>
                  No overlay folder on this host yet. Create {overlays.data.root}/&lt;id&gt;/OVERLAY.md, then refresh.
                </Text>
              ) : null}
              {overlays.data?.rootExists && overlays.data.overlays.length === 0 ? (
                <Text style={styles.muted}>No overlays in {overlays.data.root}.</Text>
              ) : null}
              {available.map((overlay) => (
                <Pressable
                  key={overlay.name}
                  accessibilityRole="button"
                  accessibilityLabel={`Add overlay ${overlay.label}`}
                  disabled={selection.overlays.length >= MAX_OVERLAYS}
                  onPress={() => write(addOverlay(selection.overlays, overlay.name))}
                  style={styles.row}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.text}>
                      {overlay.label}
                      {overlay.version ? <Text style={styles.muted}>  v{overlay.version}</Text> : null}
                    </Text>
                    <Text style={styles.muted}>{overlay.description}</Text>
                    {overlay.warnings.map((warning) => (
                      <Text key={warning} style={styles.warning}>{warning}</Text>
                    ))}
                  </View>
                  <Text style={styles.buttonText}>Add</Text>
                </Pressable>
              ))}
              {overlays.data?.issues.length ? (
                <View style={{ gap: 4 }}>
                  <Text style={styles.muted}>Invalid overlays (not selectable):</Text>
                  {overlays.data.issues.map((issue) => (
                    <Text key={issue.entry} style={styles.danger}>
                      {issue.entry}: {issue.message}
                    </Text>
                  ))}
                </View>
              ) : null}
              {overlays.data ? <Text style={styles.muted}>Overlay folder: {overlays.data.root}</Text> : null}
            </Section>
          )}

          <Section
            title="Effective instructions"
            styles={styles}
            trailing={
              <SmallButton
                label={showPreview ? "Hide" : "Show"}
                hint="Show or hide the composed NorthConn instructions"
                onPress={() => setShowPreview((value) => !value)}
                styles={styles}
              />
            }
          >
            <Text style={styles.muted}>
              Order: role first, then overlays as listed above. These instructions are added to the agent's system instructions
              and sent to the selected provider{provider ? ` (${provider})` : ""} with its requests.
            </Text>
            {showPreview && preview.isPending ? <Loading /> : null}
            {showPreview && preview.isError ? (
              <Text style={styles.danger}>Preview failed: {String(preview.error?.message ?? preview.error)}</Text>
            ) : null}
            {showPreview && preview.data && !preview.data.ok
              ? preview.data.errors.map((error) => (
                  <Text key={error.code + error.message} style={styles.danger}>
                    {error.message}
                  </Text>
                ))
              : null}
            {showPreview && preview.data?.ok ? (
              preview.data.length === 0 ? (
                <Text style={styles.muted}>Nothing selected: the agent gets no NorthConn instructions.</Text>
              ) : (
                <View style={{ gap: 6 }}>
                  <Text style={styles.muted}>
                    {preview.data.sections.map((s, i) => `${i + 1}. ${s.kind === "role" ? "Role" : "Overlay"}: ${s.label}`).join("   ")}
                  </Text>
                  <Text style={styles.muted}>About {preview.data.length.toLocaleString()} characters.</Text>
                  <ScrollView style={{ maxHeight: 320 }}>
                    <Text selectable style={styles.code}>
                      {preview.data.text}
                    </Text>
                  </ScrollView>
                </View>
              )
            ) : null}
          </Section>
        </View>
      </Modal.Content>
    </Modal>
  );
}
