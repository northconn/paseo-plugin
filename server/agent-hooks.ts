// Agent lifecycle behaviour for roles and overlays, independent of the Paseo registration so it
// can be tested with plain objects.
//
// - Creation: a configured agent is validated (role exists, every overlay composes) before any
//   provider process starts; a problem rejects the creation with an explicit error.
// - Every open: the contribution is recomposed from the canonical role and the current overlay
//   files and returned for `appendSystemPrompt`. Paseo applies it for this launch only and does
//   not save it, so reopening never accumulates copies.
// - A configured agent never starts without its instructions: an invalid configuration, a missing
//   role or overlay, or a provider that is not verified to deliver plugin instructions (see
//   providers.ts) rejects the creation or fails the open.

import type { AgentConfiguration } from "../shared/contracts.ts";
import { CompositionError, type Composition, compose, readConfiguration } from "./composition.ts";
import type { Logger } from "./log.ts";
import { type ProviderSupport, unsupportedMessage } from "./providers.ts";

/** Resolves a provider's support lazily: only configured agents need the daemon configuration. */
export type SupportLookup = (provider: string) => Promise<ProviderSupport>;

export interface AgentHookDeps {
  overlayRoot(): Promise<string>;
  log: Logger;
  pluginVersion: string;
}

export interface OpenRequest {
  agentId: string;
  provider: string;
  reason: string;
  purpose: "interactive" | "history";
  metadata: Readonly<Record<string, unknown>>;
  capabilities: { readonly appendSystemPrompt: boolean };
}

const evidence = (configuration: AgentConfiguration, composition: Composition) => ({
  role: configuration.role,
  overlays: [...configuration.overlays],
  roleSha256: composition.sections.find((s) => s.kind === "role")?.sha256 ?? null,
  overlaySha256: Object.fromEntries(composition.sections.filter((s) => s.kind === "overlay").map((s) => [s.name, s.sha256])),
  composedSha256: composition.sha256,
  length: composition.length,
});

export function createAgentHooks(deps: AgentHookDeps) {
  const fail = (event: string, error: unknown, fields: Record<string, string | null>): never => {
    const code = error instanceof CompositionError ? error.code : "internal-error";
    deps.log(event, { ...fields, pluginVersion: deps.pluginVersion, code, message: String((error as Error)?.message ?? error) }, "error");
    if (error instanceof CompositionError) throw new Error(`NorthConn: ${error.message}`);
    throw error;
  };

  return {
    /** For `agent.create.before`: rejects a creation whose configuration cannot be composed. */
    async validateCreate(
      metadata: Readonly<Record<string, unknown>> | undefined,
      provider: string,
      support: SupportLookup,
    ): Promise<void> {
      let configuration: AgentConfiguration | null = null;
      try {
        configuration = readConfiguration(metadata ?? {});
        if (!configuration) return;
        await requireSupported(provider, support);
        const composition = await compose(configuration, { overlayRoot: await deps.overlayRoot() });
        deps.log("configuration.validated", { pluginVersion: deps.pluginVersion, ...evidence(configuration, composition) });
      } catch (error) {
        fail(isUnsupported(error) ? "provider.unsupported" : "configuration.rejected", error, {
          phase: "create",
          provider,
          role: configuration?.role ?? null,
        });
      }
    },

    /**
     * For `agent.open.before`: the text to append, or null when the agent has no NorthConn
     * configuration or the open only reads history. Throws when a configured agent cannot get it.
     */
    async contribution(request: OpenRequest, support: SupportLookup): Promise<string | null> {
      if (request.purpose === "history") return null;
      const base = { phase: "open", agentId: request.agentId, provider: request.provider, reason: request.reason };
      let configuration: AgentConfiguration | null;
      try {
        configuration = readConfiguration(request.metadata);
      } catch (error) {
        return fail("configuration.rejected", error, base);
      }
      if (!configuration) return null;
      try {
        if (!request.capabilities.appendSystemPrompt) {
          throw new CompositionError(
            "unsupported-provider",
            `the provider "${request.provider}" does not apply plugin system instructions, so this agent's NorthConn role and overlays cannot be added. Use a provider that supports them, or create the agent without a NorthConn configuration.`,
          );
        }
        await requireSupported(request.provider, support);
        const composition = await compose(configuration, { overlayRoot: await deps.overlayRoot() });
        deps.log("composition.succeeded", { ...base, pluginVersion: deps.pluginVersion, ...evidence(configuration, composition) });
        return composition.text;
      } catch (error) {
        return fail(isUnsupported(error) ? "provider.unsupported" : "composition.failed", error, base);
      }
    },
  };
}

const isUnsupported = (error: unknown) => error instanceof CompositionError && error.code === "unsupported-provider";

async function requireSupported(provider: string, support: SupportLookup): Promise<void> {
  const result = await support(provider);
  if (!result.supported) throw new CompositionError("unsupported-provider", unsupportedMessage(result.provider));
}

/** Appends `text` to a hook's appendSystemPrompt list unless that exact text is already there. */
export function appendOnce(existing: readonly string[] | undefined, text: string): string[] {
  const list = [...(existing ?? [])];
  if (!list.includes(text)) list.push(text);
  return list;
}
