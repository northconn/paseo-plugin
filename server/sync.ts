// Installs, updates, links and removes the managed skill folders.
//
// Ownership rules:
// - A skill folder is ours only when it is a real directory holding MARKER_FILE with our owner.
// - A link is ours only when it is a symlink whose target is one of our skill folders (or, once
//   that folder is gone, a dangling `northconn-*` link into the skills home under the same name).
// - Anything else with a clashing name is a conflict: reported, never changed.

import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, readdir, readFile, readlink, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CanonicalSkill } from "./skill-types.ts";

export const MARKER_FILE = ".northconn-managed-files.json";
export const OWNER = "northconn-paseo-plugin";
const NAME_PREFIX = "northconn-";

interface Marker {
  version: 1;
  owner: typeof OWNER;
  files: Record<string, string>;
}

export type SyncEvent =
  | { action: "installed" | "updated" | "unchanged" | "removed"; path: string }
  | { action: "linked" | "unlinked"; path: string; target: string }
  | { action: "conflict"; path: string; reason: string };

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

function digest(skill: CanonicalSkill): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [rel, text] of Object.entries(skill.files)) files[rel] = sha256(text);
  return files;
}

function assertSafeRelative(rel: string): void {
  const parts = rel.split("/");
  if (path.isAbsolute(rel) || parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`Unsafe skill file path: ${rel}`);
  }
}

async function lstatOrNull(p: string) {
  try {
    return await lstat(p);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function readMarker(dir: string): Promise<Marker | null> {
  try {
    const parsed = JSON.parse(await readFile(path.join(dir, MARKER_FILE), "utf8")) as Partial<Marker>;
    if (parsed.version !== 1 || parsed.owner !== OWNER || typeof parsed.files !== "object" || !parsed.files) {
      return null;
    }
    return parsed as Marker;
  } catch {
    return null;
  }
}

/** True when `dir` is a real directory that carries our marker. */
export async function isManagedDir(dir: string): Promise<boolean> {
  const stat = await lstatOrNull(dir);
  return !!stat && stat.isDirectory() && (await readMarker(dir)) !== null;
}

async function matchesOnDisk(dir: string, wanted: Record<string, string>): Promise<boolean> {
  const marker = await readMarker(dir);
  if (!marker) return false;
  const keys = Object.keys(wanted);
  if (keys.length !== Object.keys(marker.files).length) return false;
  for (const rel of keys) {
    if (marker.files[rel] !== wanted[rel]) return false;
    try {
      if (sha256(await readFile(path.join(dir, ...rel.split("/")), "utf8")) !== wanted[rel]) return false;
    } catch {
      return false;
    }
  }
  return true;
}

const tempName = (home: string, name: string, kind: string) =>
  path.join(home, `.${name}.${kind}-${randomBytes(6).toString("hex")}`);

async function writeSkillAtomically(home: string, skill: CanonicalSkill, replace: boolean): Promise<void> {
  const dest = path.join(home, skill.name);
  const staging = tempName(home, skill.name, "northconn-staging");
  try {
    await mkdir(staging);
    for (const [rel, text] of Object.entries(skill.files)) {
      assertSafeRelative(rel);
      const file = path.join(staging, ...rel.split("/"));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    const marker: Marker = { version: 1, owner: OWNER, files: digest(skill) };
    await writeFile(path.join(staging, MARKER_FILE), `${JSON.stringify(marker, null, 2)}\n`);
    if (replace) {
      const retired = tempName(home, skill.name, "northconn-retired");
      await rename(dest, retired);
      await rename(staging, dest);
      await rm(retired, { recursive: true, force: true });
    } else {
      await rename(staging, dest);
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/**
 * Makes `home` hold exactly the given skills among the folders we own: installs missing ones,
 * rewrites changed ones, removes ours that are no longer in the set, and leaves every other
 * entry alone. Returns the names that are now ours and current.
 */
export async function installSkills(
  home: string,
  skills: readonly CanonicalSkill[],
  events: SyncEvent[] = [],
): Promise<string[]> {
  await mkdir(home, { recursive: true });
  const current: string[] = [];
  for (const skill of skills) {
    const dest = path.join(home, skill.name);
    const stat = await lstatOrNull(dest);
    if (!stat) {
      await writeSkillAtomically(home, skill, false);
      events.push({ action: "installed", path: dest });
    } else if (!(await isManagedDir(dest))) {
      events.push({ action: "conflict", path: dest, reason: "exists and is not managed by this plugin" });
      continue;
    } else if (await matchesOnDisk(dest, digest(skill))) {
      events.push({ action: "unchanged", path: dest });
    } else {
      await writeSkillAtomically(home, skill, true);
      events.push({ action: "updated", path: dest });
    }
    current.push(skill.name);
  }
  await removeManaged(home, new Set(skills.map((skill) => skill.name)), events);
  return current;
}

/** Removes the folders we own in `home`, except those named in `keep`. */
async function removeManaged(home: string, keep: ReadonlySet<string>, events: SyncEvent[]): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(home);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const entry of entries) {
    if (entry.startsWith(".") || keep.has(entry)) continue;
    const dir = path.join(home, entry);
    if (await isManagedDir(dir)) {
      await rm(dir, { recursive: true, force: true });
      events.push({ action: "removed", path: dir });
    }
  }
}

/** Resolves a symlink to an absolute target, or null when `p` is not a symlink. */
async function linkTarget(p: string): Promise<string | null> {
  const stat = await lstatOrNull(p);
  if (!stat?.isSymbolicLink()) return null;
  return path.resolve(path.dirname(p), await readlink(p));
}

/** True when the symlink at `link` (pointing at `target`) belongs to this plugin. */
async function isOurLink(link: string, target: string, home: string): Promise<boolean> {
  if (path.dirname(target) !== path.resolve(home)) return false;
  if (await isManagedDir(target)) return true;
  const name = path.basename(link);
  return name.startsWith(NAME_PREFIX) && path.basename(target) === name && !(await lstatOrNull(target));
}

/** Removes our links in `linkDir`, except those to skills named in `keep`. */
export async function unlinkSkills(
  linkDir: string,
  home: string,
  keep: ReadonlySet<string> = new Set(),
  events: SyncEvent[] = [],
): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(linkDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const entry of entries) {
    const link = path.join(linkDir, entry);
    const target = await linkTarget(link);
    if (!target || (keep.has(entry) && target === path.join(path.resolve(home), entry))) continue;
    if (await isOurLink(link, target, home)) {
      await rm(link, { force: true });
      events.push({ action: "unlinked", path: link, target });
    }
  }
}

/**
 * Points `linkDir/<name>` at `home/<name>` for each name; creates `linkDir` when missing and
 * returns true when it did.
 */
export async function linkSkills(
  linkDir: string,
  home: string,
  names: readonly string[],
  events: SyncEvent[] = [],
): Promise<boolean> {
  const created = (await mkdir(linkDir, { recursive: true })) !== undefined;
  await unlinkSkills(linkDir, home, new Set(names), events);
  for (const name of names) {
    const link = path.join(linkDir, name);
    const target = path.join(path.resolve(home), name);
    const stat = await lstatOrNull(link);
    if (!stat) {
      await symlink(target, link, process.platform === "win32" ? "junction" : "dir");
      events.push({ action: "linked", path: link, target });
      continue;
    }
    const existing = await linkTarget(link);
    if (existing !== target) {
      events.push({ action: "conflict", path: link, reason: "exists and is not a link to the managed skill" });
    }
  }
  return created;
}

/** Removes our links from every `linkDirs` entry, then our skill folders from `home`. */
export async function removeAll(home: string, linkDirs: Iterable<string>, events: SyncEvent[] = []): Promise<void> {
  for (const linkDir of linkDirs) await unlinkSkills(linkDir, home, new Set(), events);
  await removeManaged(home, new Set(), events);
}
