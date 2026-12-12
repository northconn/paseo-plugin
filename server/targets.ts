// Works out where agents look for skills.
//
// - Codex reads user skills from ~/.agents/skills, which holds the managed folders.
// - Each Claude Code configuration directory (CLAUDE_CONFIG_DIR, default ~/.claude) gets a
//   `skills/` entry per skill that links to the managed folder.
//
// Claude providers are read from the daemon configuration (`paseo.config.get()`): built-in
// `claude` and every custom provider that extends it, directly or through another custom one.
// Only the `extends` field and the CLAUDE_CONFIG_DIR value are read; nothing is written.

import { existsSync, statSync } from "node:fs";
import path from "node:path";

export interface TargetEnvironment {
  /** The user's home directory on the daemon host. */
  home: string;
  /** The daemon's environment, inherited by providers that do not override it. */
  env: Readonly<Record<string, string | undefined>>;
  /** Overridable for tests. */
  isDirectory?: (p: string) => boolean;
}

const defaultIsDirectory = (p: string) => existsSync(p) && statSync(p).isDirectory();

/** The folder that holds the managed skills. */
export function skillsHome({ home }: TargetEnvironment): string {
  return path.join(home, ".agents", "skills");
}

function expandHome(value: string, home: string): string | null {
  const expanded = value === "~" ? home : value.startsWith("~/") ? path.join(home, value.slice(2)) : value;
  return path.isAbsolute(expanded) ? path.normalize(expanded) : null;
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

function isClaude(id: string, providers: Record<string, unknown>, seen = new Set<string>()): boolean {
  if (id === "claude") return true;
  if (seen.has(id)) return false;
  seen.add(id);
  const parent = record(providers[id])?.extends;
  return typeof parent === "string" && isClaude(parent, providers, seen);
}

/**
 * The `skills` folders of the Claude configuration directories in use. A configuration
 * directory that does not exist yet is skipped: the plugin never creates one.
 */
export function claudeSkillDirs(daemonConfig: unknown, target: TargetEnvironment): string[] {
  const isDirectory = target.isDirectory ?? defaultIsDirectory;
  const inherited = target.env.CLAUDE_CONFIG_DIR || path.join(target.home, ".claude");
  const configDirs = new Set<string>();
  const add = (value: string) => {
    const dir = expandHome(value, target.home);
    if (dir) configDirs.add(dir);
  };
  add(inherited);

  const providers = record(record(daemonConfig)?.providers) ?? {};
  for (const [id, entry] of Object.entries(providers)) {
    const provider = record(entry);
    if (!provider || provider.enabled === false || !isClaude(id, providers)) continue;
    const configDir = record(provider.env)?.CLAUDE_CONFIG_DIR;
    add(typeof configDir === "string" && configDir ? configDir : inherited);
  }
  return [...configDirs].filter(isDirectory).map((dir) => path.join(dir, "skills"));
}
