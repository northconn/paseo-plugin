// Contracts shared by the daemon side (server/) and the app side (client/).

import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Agent metadata key holding the NorthConn configuration. */
export const METADATA_KEY = "northconn";
export const SCHEMA_VERSION = 1;

/** Role and overlay identifiers: lower case, digits and dashes, used as folder names. */
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const MAX_OVERLAYS = 16;
/** Largest accepted OVERLAY.md, in bytes. */
export const MAX_OVERLAY_BYTES = 64 * 1024;

const id = z.string().regex(ID_PATTERN);

/** The NorthConn configuration stored on an agent under METADATA_KEY. Ids only, never content. */
export const agentConfigurationSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    role: id.nullable(),
    overlays: z
      .array(id)
      .max(MAX_OVERLAYS)
      .refine((list) => new Set(list).size === list.length, "overlays must not repeat"),
  })
  .strict();
export type AgentConfiguration = z.infer<typeof agentConfigurationSchema>;

/** The metadata value for a selection; null when nothing is selected (no NorthConn contribution). */
export function configurationValue(role: string | null, overlays: readonly string[]): AgentConfiguration | null {
  if (role === null && overlays.length === 0) return null;
  return { schemaVersion: SCHEMA_VERSION, role, overlays: [...overlays] };
}

/** Reads a selection back from agent metadata; anything unusable reads as empty plus an error. */
export function readSelection(metadata: Readonly<Record<string, unknown>>): {
  role: string | null;
  overlays: string[];
  error: string | null;
} {
  const raw = metadata[METADATA_KEY];
  if (raw === undefined || raw === null) return { role: null, overlays: [], error: null };
  const parsed = agentConfigurationSchema.safeParse(raw);
  if (!parsed.success) return { role: null, overlays: [], error: "The stored NorthConn configuration is invalid." };
  return { role: parsed.data.role, overlays: parsed.data.overlays, error: null };
}

const roleInfo = z.object({ name: z.string(), label: z.string(), description: z.string() });
export type RoleInfo = z.infer<typeof roleInfo>;

export const listRolesRpc = defineRpc({
  name: "northconn.roles.list",
  input: z.object({}),
  output: z.object({ roles: z.array(roleInfo) }),
});

const overlayInfo = z.object({
  name: z.string(),
  label: z.string(),
  description: z.string(),
  version: z.string().nullable(),
  warnings: z.array(z.string()),
});
export type OverlayInfo = z.infer<typeof overlayInfo>;

const overlayIssue = z.object({ entry: z.string(), code: z.string(), message: z.string() });
export type OverlayIssue = z.infer<typeof overlayIssue>;

export const listOverlaysRpc = defineRpc({
  name: "northconn.overlays.list",
  input: z.object({}),
  output: z.object({
    /** The overlay root on the daemon host, after settings and defaults. */
    root: z.string(),
    rootExists: z.boolean(),
    overlays: z.array(overlayInfo),
    issues: z.array(overlayIssue),
  }),
});

const compositionError = z.object({ code: z.string(), message: z.string() });
export type CompositionErrorInfo = z.infer<typeof compositionError>;

export const previewCompositionRpc = defineRpc({
  name: "northconn.composition.preview",
  input: z.object({
    role: id.nullable(),
    overlays: z.array(id).max(MAX_OVERLAYS),
    /** Return the composed instructions themselves; otherwise only validation, hashes and length. */
    includeText: z.boolean(),
  }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      text: z.string().nullable(),
      length: z.number(),
      sha256: z.string().nullable(),
      sections: z.array(z.object({ kind: z.enum(["role", "overlay"]), name: z.string(), label: z.string(), sha256: z.string() })),
    }),
    z.object({ ok: z.literal(false), errors: z.array(compositionError) }),
  ]),
});

/** Host-scope plugin settings. An empty overlayRoot means ~/.agents/overlays on the daemon host. */
/** Whether NorthConn instructions reach agents on a provider (see server/providers.ts). */
export const providerSupportRpc = defineRpc({
  name: "northconn.provider.support",
  input: z.object({ provider: z.string().min(1).max(200) }),
  output: z.object({
    provider: z.string(),
    family: z.string(),
    supported: z.boolean(),
    message: z.string().nullable(),
  }),
});

export const overlaySettings = defineSettings({
  id: "overlays",
  scope: "host",
  version: 1,
  schema: z.object({
    overlayRoot: z.string().default(""),
    /**
     * Provider ids, beyond the built-in Claude and Codex families, that the operator confirmed
     * deliver plugin instructions. Separated by commas, spaces or new lines.
     */
    trustedProviders: z.string().max(2000).default(""),
  }),
});

/** The default URL of SoFa's MCP server, attached to every agent that accepts MCP servers. */
export const SOFA_MCP_DEFAULT_URL = "https://mcp.northconn.com/mcp";

/** Host-scope plugin setting for the SoFa MCP server URL (HTTP transport; OAuth by the client). */
export const sofaMcpSettings = defineSettings({
  id: "sofa-mcp",
  scope: "host",
  version: 1,
  schema: z.object({ url: z.string().url().default(SOFA_MCP_DEFAULT_URL) }),
});
