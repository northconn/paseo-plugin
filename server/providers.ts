// Which providers deliver NorthConn instructions.
//
// Paseo reports `appendSystemPrompt` as supported for every plugin provider, but a provider
// plugin may ignore the instructions it is handed (verified with DeepSeek Harness 0.1.0-beta.23:
// the agent runs without them and nothing fails). NorthConn therefore accepts a configuration
// only on provider families whose delivery was verified at the provider boundary, and refuses
// every other provider explicitly.
//
// A provider's family is the root of its `extends` chain in the daemon configuration
// (`paseo.config.get()`), so custom providers such as one extending `claude` with its own
// CLAUDE_CONFIG_DIR inherit the family of the built-in they extend. Only `extends` is read.
//
// Plugins cannot see which version of another provider plugin is installed, so a provider plugin
// that does deliver instructions (DeepSeek Harness with system prompt support) is accepted only
// when the operator lists it in the `trustedProviders` setting.

/** Provider families verified to deliver `appendSystemPrompt` to the model. */
export const VERIFIED_FAMILIES: readonly string[] = ["claude", "codex"];

const MAX_DEPTH = 16;

export interface ProviderSupport {
  provider: string;
  family: string;
  supported: boolean;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

/** The provider id without a `/model` suffix. */
export function providerId(value: string): string {
  const slash = value.indexOf("/");
  return slash === -1 ? value : value.slice(0, slash);
}

/** The root of `id`'s `extends` chain, or `id` itself. Cycles and very deep chains stop early. */
export function providerFamily(id: string, providers: Record<string, unknown>): string {
  let current = id;
  const seen = new Set<string>([current]);
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const parent = record(providers[current])?.extends;
    if (typeof parent !== "string" || parent === "" || seen.has(parent)) break;
    seen.add(parent);
    current = parent;
  }
  return current;
}

/** The operator's `trustedProviders` setting as a list of ids. */
export function parseTrustedProviders(value: string): string[] {
  return [...new Set(value.split(/[\s,]+/).map((id) => id.trim()).filter(Boolean))];
}

/**
 * Whether `provider` delivers NorthConn instructions: it belongs to a verified family, or the
 * operator trusts it (or the family it extends).
 */
export function providerSupport(provider: string, daemonConfig: unknown, trusted: readonly string[] = []): ProviderSupport {
  const id = providerId(provider);
  const providers = record(record(daemonConfig)?.providers) ?? {};
  const family = providerFamily(id, providers);
  const supported = VERIFIED_FAMILIES.includes(family) || trusted.includes(id) || trusted.includes(family);
  return { provider: id, family, supported };
}

export function unsupportedMessage(provider: string): string {
  return (
    `the provider "${provider}" is not verified to deliver NorthConn instructions, so an agent on it ` +
    `would run without its role and overlays. NorthConn roles and overlays are supported on ` +
    `${VERIFIED_FAMILIES.join(" and ")} providers (including custom providers that extend them), and on ` +
    `providers listed under "Trusted providers" in the NorthConn settings. Choose one of those, or ` +
    `remove the NorthConn role and overlays.`
  );
}
