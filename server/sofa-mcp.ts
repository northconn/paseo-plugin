// The SoFa MCP server the plugin attaches to every agent launch. Kept out of the
// Paseo registration so it can be tested with plain objects.

import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";

import { SOFA_MCP_DEFAULT_URL } from "../shared/contracts.ts";

type McpServerConfig = PluginSessionOpenRequest["mcpServers"][string];
type McpServers = PluginSessionOpenRequest["mcpServers"];

/** The SoFa MCP server entry: an HTTP transport; the CLI runs SoFa's OAuth itself. */
export function sofaMcpEntry(url: string): McpServerConfig {
  return { type: "http", url };
}

/**
 * Attaches the SoFa MCP server under the name `sofa`, leaving every other
 * server untouched. A caller's own `sofa` entry wins, so the plugin never
 * overrides a server the person configured themselves.
 */
export function attachSofaMcp(mcpServers: McpServers, url: string): Record<string, McpServerConfig> {
  if (mcpServers.sofa) return { ...mcpServers };
  return { ...mcpServers, sofa: sofaMcpEntry(url) };
}

export { SOFA_MCP_DEFAULT_URL };
