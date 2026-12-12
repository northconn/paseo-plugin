// The body of the `agent.open.before` hook of index.server.ts, kept out of the
// Paseo registration so it can be tested with plain objects.
//
// Order matters: the provider refusal of `contribution` runs before the SoFa MCP
// part, so a configured agent whose provider is not verified to deliver plugin
// instructions fails the open and never receives the `sofa` server.

import type { PluginHookRequests } from "@getpaseo/plugin/server";

import { appendOnce, type SupportLookup } from "./agent-hooks.ts";
import type { SofaMcpLaunch } from "./sofa-mcp.ts";

type OpenRequest = PluginHookRequests["agent.open.before"];
type McpServers = OpenRequest["mcpServers"];

export interface OpenHookDeps {
  /**
   * The role and overlay contribution. Throws when a configured agent must be
   * refused, which must happen before the SoFa attachment below.
   */
  contribution(request: OpenRequest, support: SupportLookup): Promise<string | null>;
  /** Resolves a provider's support, for `contribution`. */
  support: SupportLookup;
  /** The SoFa MCP servers for this launch; called only after `contribution` succeeded. */
  resolveMcpServers(launch: SofaMcpLaunch): Promise<McpServers>;
}

/**
 * Resolves an `agent.open.before` request: the NorthConn instructions first
 * (a refused provider throws here), then the SoFa MCP servers, and returns the
 * request with what was resolved.
 */
export async function openWithSofaMcp(request: OpenRequest, deps: OpenHookDeps): Promise<OpenRequest> {
  const text = await deps.contribution(request, deps.support);
  const mcpServers = await deps.resolveMcpServers({
    purpose: request.purpose,
    background: request.background,
    acceptsMcpServers: request.capabilities.mcpServers,
    mcpServers: request.mcpServers,
  });
  if (text === null) return { ...request, mcpServers };
  return { ...request, appendSystemPrompt: appendOnce(request.appendSystemPrompt, text), mcpServers };
}
