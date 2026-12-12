// Builds the NorthConn system prompt contribution from a configuration.
//
// Order: the role (if any), then each overlay in the stored order. Every section has a clear
// heading; frontmatter is never included. The result is rebuilt from the canonical role and the
// current overlay files every time, so a changed definition applies at the next agent open.

import { type AgentConfiguration, agentConfigurationSchema, METADATA_KEY } from "../shared/contracts.ts";
import { loadOverlay, OverlayError, sha256 } from "./overlays.ts";
import { findRole, type RoleDefinition } from "./roles.ts";

export type CompositionErrorCode =
  | "invalid-configuration"
  | "unknown-role"
  | "overlay-unavailable"
  | "unsupported-provider";

export class CompositionError extends Error {
  readonly code: CompositionErrorCode;
  readonly detail: string | undefined;
  constructor(code: CompositionErrorCode, message: string, detail?: string) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

export interface ComposedSection {
  kind: "role" | "overlay";
  name: string;
  label: string;
  /** SHA-256 of the instructions body. */
  sha256: string;
}

export interface Composition {
  text: string;
  sha256: string;
  length: number;
  sections: ComposedSection[];
}

/**
 * Reads the NorthConn configuration from agent metadata. Returns null when the agent has none,
 * or when it selects nothing; throws CompositionError when the stored value is invalid.
 */
export function readConfiguration(metadata: Readonly<Record<string, unknown>>): AgentConfiguration | null {
  const raw = metadata[METADATA_KEY];
  if (raw === undefined || raw === null) return null;
  const parsed = agentConfigurationSchema.safeParse(raw);
  if (!parsed.success) {
    const version = (raw as { schemaVersion?: unknown })?.schemaVersion;
    const hint =
      typeof version === "number" && version !== 1
        ? ` It uses schema version ${version}; this plugin version understands version 1.`
        : "";
    throw new CompositionError(
      "invalid-configuration",
      `the configuration stored on this agent is invalid.${hint}`,
      parsed.error.issues.map((issue) => `${issue.path.join(".") || "value"}: ${issue.message}`).join("; "),
    );
  }
  if (parsed.data.role === null && parsed.data.overlays.length === 0) return null;
  return parsed.data;
}

const roleHeading = (role: RoleDefinition) => `# NorthConn Agent Role: ${role.label}`;
const overlayHeading = (label: string) => `# NorthConn Operational Overlay: ${label}`;

/** Composes the configuration. Throws CompositionError naming every role or overlay that is unusable. */
export async function compose(
  configuration: Pick<AgentConfiguration, "role" | "overlays">,
  options: { overlayRoot: string; findRole?: (name: string) => RoleDefinition | null },
): Promise<Composition> {
  const lookup = options.findRole ?? ((name: string) => findRole(name));
  const problems: string[] = [];
  const parts: string[] = [];
  const sections: ComposedSection[] = [];

  if (configuration.role !== null) {
    const role = lookup(configuration.role);
    if (!role) {
      throw new CompositionError("unknown-role", `the role "${configuration.role}" is not available in this plugin version.`);
    }
    parts.push(`${roleHeading(role)}\n\n${role.instructions}`);
    sections.push({ kind: "role", name: role.name, label: role.label, sha256: sha256(role.instructions) });
  }

  const seen = new Set<string>();
  for (const id of configuration.overlays) {
    if (seen.has(id)) continue; // never inject the same overlay twice
    seen.add(id);
    try {
      const overlay = await loadOverlay(options.overlayRoot, id);
      parts.push(`${overlayHeading(overlay.label)}\n\n${overlay.instructions}`);
      sections.push({ kind: "overlay", name: overlay.name, label: overlay.label, sha256: sha256(overlay.instructions) });
    } catch (error) {
      if (!(error instanceof OverlayError)) throw error;
      problems.push(error.message);
    }
  }
  if (problems.length) {
    throw new CompositionError(
      "overlay-unavailable",
      `the selected overlays cannot be used: ${problems.join(" ")}`,
    );
  }

  const text = parts.join("\n\n");
  return { text, sha256: sha256(text), length: text.length, sections };
}
