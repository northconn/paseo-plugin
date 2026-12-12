// Local operational overlays: <root>/<id>/OVERLAY.md on the daemon host, owned by the operator.
//
// This module only reads. It never writes, moves or deletes anything under the root, and it
// reads the filesystem on every call, so added, changed and removed overlays need no restart.
//
// Safety rules:
// - Callers pass overlay ids, never paths; an id must match ID_PATTERN, which excludes `/`, `.`
//   and `..`, so it always names a direct child of the root.
// - The root and every overlay path are resolved with realpath; a folder or OVERLAY.md whose real
//   path is outside the real root is rejected. Symlinks that stay inside the root are allowed.
// - OVERLAY.md must be a regular file of at most MAX_OVERLAY_BYTES, in UTF-8.
// - Frontmatter is parsed by the strict reader in frontmatter.ts and never evaluated; unknown
//   fields are reported and otherwise ignored.

import { createHash } from "node:crypto";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { ID_PATTERN, MAX_OVERLAY_BYTES, type OverlayInfo, type OverlayIssue } from "../shared/contracts.ts";
import { FrontmatterError, parseFrontmatter } from "./frontmatter.ts";

export const OVERLAY_FILE = "OVERLAY.md";
const KNOWN_FIELDS = new Set(["name", "label", "description", "version"]);
const MAX_LABEL = 80;
const MAX_DESCRIPTION = 500;

export type OverlayErrorCode =
  | "invalid-id"
  | "not-found"
  | "outside-root"
  | "not-a-file"
  | "too-large"
  | "unreadable"
  | "invalid-encoding"
  | "invalid-frontmatter"
  | "invalid-metadata"
  | "name-mismatch"
  | "empty"
  | "root-invalid";

export class OverlayError extends Error {
  readonly code: OverlayErrorCode;
  readonly overlay: string;
  constructor(code: OverlayErrorCode, overlay: string, message: string) {
    super(message);
    this.code = code;
    this.overlay = overlay;
  }
}

export interface Overlay extends OverlayInfo {
  /** The Markdown body, without frontmatter. */
  instructions: string;
}

export interface OverlayListing {
  root: string;
  rootExists: boolean;
  overlays: OverlayInfo[];
  issues: OverlayIssue[];
}

const errno = (error: unknown) => (error as NodeJS.ErrnoException)?.code;

const inside = (root: string, target: string) => {
  const rel = path.relative(root, target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
};

/** The real path of the root, or null when it does not exist. Throws when it is not a folder. */
async function realRoot(root: string): Promise<string | null> {
  if (!path.isAbsolute(root)) throw new OverlayError("root-invalid", "", `The overlay root must be an absolute path: ${root}`);
  let real: string;
  try {
    real = await realpath(root);
  } catch (error) {
    if (errno(error) === "ENOENT") return null;
    throw new OverlayError("root-invalid", "", `The overlay root cannot be read (${errno(error) ?? "error"}).`);
  }
  if (!(await stat(real)).isDirectory()) throw new OverlayError("root-invalid", "", `The overlay root is not a folder: ${root}`);
  return real;
}

async function readOverlayIn(rootReal: string, id: string): Promise<Overlay> {
  if (!ID_PATTERN.test(id)) {
    throw new OverlayError("invalid-id", id, `"${id}" is not a valid overlay id (lower case letters, digits and dashes).`);
  }
  const fail = (code: OverlayErrorCode, message: string) => new OverlayError(code, id, `Overlay "${id}": ${message}`);

  let dir: string;
  try {
    dir = await realpath(path.join(rootReal, id));
  } catch (error) {
    if (errno(error) === "ENOENT") throw fail("not-found", "not found in the overlay root.");
    throw fail("unreadable", `cannot be read (${errno(error) ?? "error"}).`);
  }
  if (!inside(rootReal, dir)) throw fail("outside-root", "its folder resolves outside the overlay root.");
  if (!(await stat(dir)).isDirectory()) throw fail("not-a-file", "is not a folder.");

  let file: string;
  try {
    file = await realpath(path.join(dir, OVERLAY_FILE));
  } catch (error) {
    if (errno(error) === "ENOENT") throw fail("not-found", `${OVERLAY_FILE} is missing.`);
    throw fail("unreadable", `${OVERLAY_FILE} cannot be read (${errno(error) ?? "error"}).`);
  }
  if (!inside(rootReal, file)) throw fail("outside-root", `${OVERLAY_FILE} resolves outside the overlay root.`);
  const info = await stat(file);
  if (!info.isFile()) throw fail("not-a-file", `${OVERLAY_FILE} is not a regular file.`);
  if (info.size > MAX_OVERLAY_BYTES) throw fail("too-large", `${OVERLAY_FILE} is larger than ${MAX_OVERLAY_BYTES / 1024} KiB.`);

  let bytes: Buffer;
  try {
    bytes = await readFile(file);
  } catch (error) {
    throw fail("unreadable", `${OVERLAY_FILE} cannot be read (${errno(error) ?? "error"}).`);
  }
  if (bytes.length > MAX_OVERLAY_BYTES) throw fail("too-large", `${OVERLAY_FILE} is larger than ${MAX_OVERLAY_BYTES / 1024} KiB.`);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw fail("invalid-encoding", `${OVERLAY_FILE} is not valid UTF-8.`);
  }

  let fields: Record<string, string>;
  let body: string;
  try {
    ({ fields, body } = parseFrontmatter(text));
  } catch (error) {
    if (error instanceof FrontmatterError) throw fail("invalid-frontmatter", error.message);
    throw error;
  }
  for (const key of ["name", "label", "description"]) {
    if (!fields[key]) throw fail("invalid-metadata", `frontmatter "${key}" is required.`);
  }
  if (fields.name !== id) throw fail("name-mismatch", `frontmatter name "${fields.name}" must equal the folder name.`);
  if (fields.label.length > MAX_LABEL) throw fail("invalid-metadata", `label is longer than ${MAX_LABEL} characters.`);
  if (fields.description.length > MAX_DESCRIPTION) {
    throw fail("invalid-metadata", `description is longer than ${MAX_DESCRIPTION} characters.`);
  }
  if (!body) throw fail("empty", "the instructions (Markdown after the frontmatter) are empty.");

  const unknown = Object.keys(fields).filter((key) => !KNOWN_FIELDS.has(key)).sort();
  return {
    name: id,
    label: fields.label,
    description: fields.description,
    version: fields.version ? fields.version : null,
    warnings: unknown.length ? [`Ignored unknown frontmatter fields: ${unknown.join(", ")}.`] : [],
    instructions: body,
  };
}

/** Reads one overlay by id. Throws OverlayError with a specific code when it cannot be used. */
export async function loadOverlay(root: string, id: string): Promise<Overlay> {
  if (!ID_PATTERN.test(id)) {
    throw new OverlayError("invalid-id", id, `"${id}" is not a valid overlay id (lower case letters, digits and dashes).`);
  }
  const rootReal = await realRoot(root);
  if (!rootReal) throw new OverlayError("not-found", id, `Overlay "${id}": the overlay root ${root} does not exist.`);
  return readOverlayIn(rootReal, id);
}

/** Lists the valid overlays (sorted by id) and the problems with the invalid ones. */
export async function listOverlays(root: string): Promise<OverlayListing> {
  let rootReal: string | null;
  try {
    rootReal = await realRoot(root);
  } catch (error) {
    if (error instanceof OverlayError) {
      return { root, rootExists: false, overlays: [], issues: [{ entry: root, code: error.code, message: error.message }] };
    }
    throw error;
  }
  if (!rootReal) return { root, rootExists: false, overlays: [], issues: [] };

  const overlays: OverlayInfo[] = [];
  const issues: OverlayIssue[] = [];
  const entries = (await readdir(rootReal, { withFileTypes: true }))
    .filter((entry) => !entry.name.startsWith(".") && (entry.isDirectory() || entry.isSymbolicLink()))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const entry of entries) {
    try {
      const { instructions: _instructions, ...info } = await readOverlayIn(rootReal, entry);
      overlays.push(info);
    } catch (error) {
      if (!(error instanceof OverlayError)) throw error;
      // A symlink to a file or to nothing is not an overlay candidate worth reporting.
      if (error.code === "not-a-file" && !ID_PATTERN.test(entry)) continue;
      issues.push({ entry, code: error.code, message: error.message });
    }
  }
  return { root, rootExists: true, overlays, issues };
}

export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
