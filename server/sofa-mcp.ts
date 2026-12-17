// The SoFa MCP server the plugin attaches to every agent launch. Kept out of the
// Paseo registration so it can be tested with plain objects.

import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";

import { SOFA_MCP_DEFAULT_URL } from "../shared/contracts.ts";
import type { Logger } from "./log.ts";

type McpServerConfig = PluginSessionOpenRequest["mcpServers"][string];
type McpServers = PluginSessionOpenRequest["mcpServers"];

/**
 * Hosts the sofa-mcp host-scope setting may point at. A configured setting URL
 * is accepted only when it is an https URL on one of these hosts; anything else
 * is logged and the default URL is used. Not applied to `SOFA_MCP_URL`, which
 * the installation's chart sets.
 */
export const SOFA_MCP_ALLOWED_HOSTS = ["mcp.northconn.com"] as const;

/**
 * Provider families that receive the SoFa MCP server. SoFa's server requires OAuth, which the
 * client must run itself: Claude Code and Codex do, and DeepSeek Harness does not, and it
 * rejects the whole session when an MCP server fails to connect. A provider outside these
 * families (a trusted provider included: trust covers instruction delivery, not OAuth) keeps
 * its servers unchanged.
 */
export const SOFA_MCP_FAMILIES: readonly string[] = ["claude", "codex"];

/** The SoFa MCP server entry: an HTTP transport; the CLI runs SoFa's OAuth itself. */
export function sofaMcpEntry(url: string): McpServerConfig {
  return { type: "http", url };
}

/**
 * Attaches the SoFa MCP server under the name `sofa`, leaving every other
 * server untouched. Defensive: Paseo 0.21.x always hands a plugin an empty
 * `mcpServers` map, so the guard below never sees an entry. If a later daemon
 * passes existing servers, a `sofa` from another plugin fails the open (Paseo
 * refuses the name collision), and against a `sofa` in the CLI's own
 * configuration the provider decides which entry wins.
 */
export function attachSofaMcp(mcpServers: McpServers, url: string): Record<string, McpServerConfig> {
  if (mcpServers.sofa) return { ...mcpServers };
  return { ...mcpServers, sofa: sofaMcpEntry(url) };
}

/** Why `url` is not an allowed SoFa MCP URL, or null when it is. */
export function sofaMcpUrlRejection(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "not a URL";
  }
  if (parsed.protocol !== "https:") return `protocol ${parsed.protocol}`;
  if (parsed.username !== "" || parsed.password !== "") return "userinfo not allowed";
  if (!(SOFA_MCP_ALLOWED_HOSTS as readonly string[]).includes(parsed.hostname)) {
    return `host ${parsed.hostname} is not allowed`;
  }
  return null;
}

/** True when `url` is an https URL on an allowed host. */
export function allowedSofaMcpUrl(url: string): boolean {
  return sofaMcpUrlRejection(url) === null;
}

/**
 * Why `url` is not an acceptable installation URL from `SOFA_MCP_URL`, or null
 * when it is. The installation's chart sets it, so the host allowlist does not
 * apply: any https host without userinfo is accepted.
 */
export function sofaMcpEnvUrlRejection(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "not a URL";
  }
  if (parsed.protocol !== "https:") return `protocol ${parsed.protocol}`;
  if (parsed.username !== "" || parsed.password !== "") return "userinfo not allowed";
  return null;
}

/** What the SoFa MCP part of `agent.open.before` needs to know about the launch. */
export interface SofaMcpLaunch {
  purpose: "interactive" | "history";
  /** A helper hidden from tabs, lists and attention; fixed at creation. */
  background: boolean;
  /** Whether the provider accepts MCP servers for this session. */
  acceptsMcpServers: boolean;
  mcpServers: McpServers;
}

export interface SofaMcpDeps {
  /** Reads the installation URL from the daemon environment (`SOFA_MCP_URL`); undefined or empty means unset. May throw. */
  readEnvUrl?(): Promise<string | undefined> | string | undefined;
  /** Reads the configured URL; undefined means "no override, use the default". May throw. */
  readUrl(): Promise<string | undefined>;
  /** The launch provider's family (see providers.ts); read only when the server would attach. May throw. */
  family(): Promise<string>;
  log: Logger;
}

/** Loggers that already recorded that SOFA_MCP_URL wins over the host-scope setting. */
const envOverrideLogged = new WeakSet<Logger>();

/**
 * The SoFa MCP part of `agent.open.before`, testable on its own. Attaches the
 * SoFa server (name `sofa`) to an interactive launch that is not a background
 * helper and whose provider accepts MCP servers; a history open, a background
 * helper and a provider without MCP keep their request's servers unchanged.
 *
 * `SOFA_MCP_URL` (read through `readEnvUrl`) comes first: when it is set and
 * non-empty, it is the only URL considered, the host allowlist does not apply,
 * and the host-scope setting is not read (logged once per logger on first use).
 * It must be an https URL with no username or password, and its normalized
 * form is attached, never the raw string; any other value attaches no `sofa`
 * server for the launch and is logged, never falling back to the setting or the
 * default. When the env is unset or empty, today's behavior stays: the
 * configured URL is used only when it is an https URL on an allowed host with
 * no username or password, and its normalized form is attached; a missing,
 * unreadable or rejected setting falls back to the default and is logged. A
 * `sofa` entry already in the request is kept rather than replaced; that guard
 * is defensive, since 0.21.x always passes an empty map.
 */
export async function resolveSofaMcpServers(
  launch: SofaMcpLaunch,
  deps: SofaMcpDeps,
): Promise<Record<string, McpServerConfig>> {
  if (launch.purpose === "history" || launch.background || !launch.acceptsMcpServers) {
    return launch.mcpServers;
  }
  let family: string;
  try {
    family = await deps.family();
  } catch (error) {
    // Without the family the server could reach a client that cannot run its OAuth and
    // would then fail the whole session, so it is left off for this launch.
    deps.log("sofa-mcp.family.failed", { message: String((error as Error)?.message ?? error) }, "error");
    return launch.mcpServers;
  }
  if (!SOFA_MCP_FAMILIES.includes(family)) {
    deps.log("sofa-mcp.skipped", { family });
    return launch.mcpServers;
  }
  let envUrl: string | undefined;
  if (deps.readEnvUrl) {
    try {
      envUrl = await deps.readEnvUrl();
    } catch (error) {
      deps.log("sofa-mcp.env.failed", { message: String((error as Error)?.message ?? error) }, "error");
      return launch.mcpServers;
    }
  }
  if (envUrl !== undefined && envUrl !== "") {
    if (!envOverrideLogged.has(deps.log)) {
      envOverrideLogged.add(deps.log);
      let hostname: string | null = null;
      try {
        hostname = new URL(envUrl).hostname || null;
      } catch {
        // The rejection log below carries the reason; never log the raw value.
      }
      deps.log("sofa-mcp.env.overrides-setting", { hostname });
    }
    const rejection = sofaMcpEnvUrlRejection(envUrl);
    if (rejection !== null) {
      deps.log("sofa-mcp.env.rejected", { reason: rejection }, "error");
      return launch.mcpServers;
    }
    return attachSofaMcp(launch.mcpServers, new URL(envUrl).href);
  }
  let url = SOFA_MCP_DEFAULT_URL;
  try {
    const configured = await deps.readUrl();
    if (configured !== undefined) {
      if (allowedSofaMcpUrl(configured)) {
        // Attach the normalized form, never the raw string: a provider with a
        // stricter URL parser could otherwise read a different host out of a
        // backslash or an embedded newline.
        url = new URL(configured).href;
      } else {
        deps.log("sofa-mcp.url.rejected", { reason: sofaMcpUrlRejection(configured) }, "error");
      }
    }
  } catch (error) {
    deps.log("sofa-mcp.settings.failed", { message: String((error as Error)?.message ?? error) }, "error");
  }
  return attachSofaMcp(launch.mcpServers, url);
}

export { SOFA_MCP_DEFAULT_URL };
