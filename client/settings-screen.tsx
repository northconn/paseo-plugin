// Settings > Plugins > NorthConn: where the daemon host looks for overlays, and which providers
// beyond Claude and Codex the operator trusts to deliver NorthConn instructions.

import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { Loading, SettingsAction, SettingsCard, SettingsInput, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { overlaySettings } from "../shared/contracts.ts";

export function NorthConnSettings({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(overlaySettings);
  const [draft, setDraft] = useState<string | null>(null);
  const [trustedDraft, setTrustedDraft] = useState<string | null>(null);
  const muted = { color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 };

  const save = useCallback(async () => {
    if (settings.status !== "ready" || draft === null) return;
    if (await settings.save({ ...settings.values, overlayRoot: draft.trim() }, settings.revision)) setDraft(null);
  }, [settings, draft]);

  const saveTrusted = useCallback(async () => {
    if (settings.status !== "ready" || trustedDraft === null) return;
    if (await settings.save({ ...settings.values, trustedProviders: trustedDraft.trim() }, settings.revision)) setTrustedDraft(null);
  }, [settings, trustedDraft]);

  if (settings.status === "loading") return <Loading />;
  return (
    <View style={{ gap: 16, padding: layout.compact ? 0 : 4 }}>
      <SettingsSection title="Overlays">
        {settings.status === "ready" ? (
          <SettingsCard>
            <SettingsInput
              label="Overlay folder"
              hint="An absolute path on this host, or ~/path. Leave empty for ~/.agents/overlays."
              initialValue={settings.values.overlayRoot}
              placeholder="~/.agents/overlays"
              onChangeText={setDraft}
              disabled={settings.saving}
              error={settings.saveError}
            />
            <SettingsAction label="Apply the new folder" actionLabel="Save" disabled={settings.saving || draft === null} onPress={save} />
          </SettingsCard>
        ) : (
          <SettingsCard>
            <SettingsAction
              label={settings.status === "invalid" ? `The stored settings are invalid: ${settings.error}` : `Settings could not be read: ${settings.error}`}
              actionLabel="Reset"
              onPress={() => void settings.reset()}
            />
          </SettingsCard>
        )}
      </SettingsSection>
      {settings.status === "ready" ? (
        <SettingsSection title="Trusted providers">
          <SettingsCard>
            <SettingsInput
              label="Other providers that deliver NorthConn instructions"
              hint="Provider ids separated by commas, for example deepseek-harness. Claude and Codex providers are always supported."
              initialValue={settings.values.trustedProviders}
              placeholder="deepseek-harness"
              onChangeText={setTrustedDraft}
              disabled={settings.saving}
              error={settings.saveError}
            />
            <SettingsAction label="Apply the provider list" actionLabel="Save" disabled={settings.saving || trustedDraft === null} onPress={saveTrusted} />
          </SettingsCard>
        </SettingsSection>
      ) : null}
      <Text style={muted}>
        List a provider only after confirming that its installed version passes Paseo's extra instructions to the model.
        A provider that drops them would run NorthConn agents without their role and overlays.
      </Text>
      <Text style={muted}>
        The plugin only reads this folder. Each overlay is a folder named after its id containing OVERLAY.md. Overlays are
        never copied, changed or removed by the plugin.
      </Text>
    </View>
  );
}
