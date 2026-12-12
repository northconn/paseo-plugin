import { homedir } from "node:os";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { CANONICAL_SKILLS } from "./server/generated/skills.ts";
import { createSkillManager } from "./server/manager.ts";

const CONFIG_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export default function contribute(server: PluginServerContext) {
  const manager = createSkillManager({
    skills: CANONICAL_SKILLS,
    target: { home: homedir(), env: process.env },
    log: (message) => console.log(`[northconn] ${message}`),
  });

  // Install for Codex (~/.agents/skills) and the default Claude configuration directory now;
  // Claude providers with their own CLAUDE_CONFIG_DIR are linked when an agent opens.
  manager.sync().catch((error) => console.error(`[northconn] skill sync failed: ${String(error)}`));

  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    if (request.purpose === "history") return undefined;
    // Never fail an agent launch over skill distribution: log and let the agent open.
    try {
      const { config } = await withTimeout(paseo.config.get(), CONFIG_TIMEOUT_MS);
      await withTimeout(manager.sync(config), CONFIG_TIMEOUT_MS);
    } catch (error) {
      console.error(`[northconn] skill sync before ${request.provider} open failed: ${String(error)}`);
    }
    return undefined;
  });

  // Runs on disable, reload, update and remove: take the managed skills away with the plugin.
  return () => manager.stop();
}
