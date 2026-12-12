// Serializes skill synchronization and removal for one plugin run.

import { readFile, rm, rmdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CanonicalSkill } from "./skill-types.ts";
import { installSkills, linkSkills, removeAll, type SyncEvent } from "./sync.ts";
import { claudeSkillDirs, skillsHome, type TargetEnvironment } from "./targets.ts";

/** Lists the Claude skill folders linked into; lives beside the managed skills. */
export const STATE_FILE = ".northconn-link-dirs.json";

const exists = (p: string) => readFile(p).then(() => true, () => false);

export interface SkillManagerOptions {
  skills: readonly CanonicalSkill[];
  target: TargetEnvironment;
  log: (message: string) => void;
}

export interface SkillManager {
  /** Installs or refreshes the skills. `daemonConfig` names extra Claude configuration directories. */
  sync(daemonConfig?: unknown): Promise<void>;
  /** Removes every managed skill and link, then ignores further syncs. */
  stop(): Promise<void>;
}

export function createSkillManager({ skills, target, log }: SkillManagerOptions): SkillManager {
  const home = skillsHome(target);
  // The Claude skill folders this plugin has linked into, kept across daemon restarts so that
  // removal reaches them even when no agent opened since the plugin started.
  const stateFile = path.join(home, STATE_FILE);
  const linkDirs = new Set<string>();
  // Link folders this plugin created; removed on stop when they are empty again.
  const createdDirs = new Set<string>();
  const loadState = async () => {
    try {
      const saved = JSON.parse(await readFile(stateFile, "utf8")) as { linkDirs?: unknown; createdDirs?: unknown };
      for (const [key, into] of [["linkDirs", linkDirs], ["createdDirs", createdDirs]] as const) {
        const value = saved[key];
        if (!Array.isArray(value)) continue;
        for (const dir of value) if (typeof dir === "string" && path.isAbsolute(dir)) into.add(dir);
      }
    } catch {
      // No state yet, or unreadable state: start from what this run discovers.
    }
  };
  const saveState = () =>
    writeFile(
      stateFile,
      `${JSON.stringify({ linkDirs: [...linkDirs].sort(), createdDirs: [...createdDirs].sort() }, null, 2)}\n`,
    );
  const loaded = loadState();
  const reported = new Set<string>();
  let stopped = false;
  let queue: Promise<void> = Promise.resolve();

  const report = (events: SyncEvent[]) => {
    for (const event of events) {
      if (event.action === "unchanged") continue;
      const line =
        event.action === "conflict"
          ? `conflict: ${event.path} ${event.reason}; left unchanged`
          : `${event.action}: ${event.path}`;
      if (event.action === "conflict" && reported.has(line)) continue;
      reported.add(line);
      log(line);
    }
  };

  const enqueue = (task: () => Promise<void>) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  return {
    sync(daemonConfig) {
      return enqueue(async () => {
        if (stopped) return;
        await loaded;
        const events: SyncEvent[] = [];
        try {
          const names = await installSkills(home, skills, events);
          let changed = !(await exists(stateFile));
          for (const dir of claudeSkillDirs(daemonConfig, target)) {
            if (!linkDirs.has(dir)) {
              linkDirs.add(dir);
              changed = true;
            }
            if (await linkSkills(dir, home, names, events)) {
              createdDirs.add(dir);
              changed = true;
            }
          }
          if (changed) await saveState();
        } finally {
          report(events);
        }
      });
    },
    stop() {
      return enqueue(async () => {
        if (stopped) return;
        stopped = true;
        await loaded;
        const events: SyncEvent[] = [];
        try {
          await removeAll(home, new Set([...linkDirs, ...claudeSkillDirs(undefined, target)]), events);
          await rm(stateFile, { force: true });
          for (const dir of createdDirs) await rmdir(dir).catch(() => {}); // only succeeds when empty
        } finally {
          report(events);
        }
      });
    },
  };
}
