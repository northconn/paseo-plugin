import { homedir } from "node:os";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  listOverlaysRpc,
  listRolesRpc,
  overlaySettings,
  previewCompositionRpc,
} from "./shared/contracts.ts";
import { appendOnce, createAgentHooks } from "./server/agent-hooks.ts";
import { CompositionError, compose } from "./server/composition.ts";
import { PLUGIN_VERSION, ROLES } from "./server/generated/roles.ts";
import { CANONICAL_SKILLS } from "./server/generated/skills.ts";
import { createLogger } from "./server/log.ts";
import { resolveOverlayRoot } from "./server/overlay-root.ts";
import { listOverlays } from "./server/overlays.ts";
import { createSkillManager } from "./server/manager.ts";
import { listRoles } from "./server/roles.ts";

const CONFIG_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export default function contribute(server: PluginServerContext) {
  const home = homedir();
  const log = createLogger();
  const settings = server.registerSettings(overlaySettings);

  const overlayRoot = async () => {
    const state = await settings.read();
    if (state.status !== "ready") {
      log("settings.invalid", { message: state.error }, "error");
      return resolveOverlayRoot("", home);
    }
    return resolveOverlayRoot(state.values.overlayRoot, home);
  };

  // v0.1.0 skill distribution, unchanged.
  const skills = createSkillManager({
    skills: CANONICAL_SKILLS,
    target: { home, env: process.env },
    log: (detail) => log("skills.sync", { detail }),
  });
  skills.sync().catch((error) => log("skills.sync.failed", { message: String(error) }, "error"));

  const hooks = createAgentHooks({ overlayRoot, log, pluginVersion: PLUGIN_VERSION });
  log("roles.discovered", { pluginVersion: PLUGIN_VERSION, roles: ROLES.map((role) => role.name) });

  server.addHook("agent.create.before", async ({ request }) => {
    await hooks.validateCreate(request.metadata);
    return undefined;
  });

  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    // Skill distribution never blocks or fails a launch.
    if (request.purpose !== "history") {
      try {
        const { config } = await withTimeout(paseo.config.get(), CONFIG_TIMEOUT_MS);
        await withTimeout(skills.sync(config), CONFIG_TIMEOUT_MS);
      } catch (error) {
        log("skills.sync.failed", { provider: request.provider, message: String(error) }, "error");
      }
    }
    // Role and overlay instructions: throws (failing the open) when a configured agent cannot get them.
    const text = await hooks.contribution(request);
    if (text === null) return undefined;
    return { ...request, appendSystemPrompt: appendOnce(request.appendSystemPrompt, text) };
  });

  server.handle(listRolesRpc, async () => ({ roles: listRoles() }));

  server.handle(listOverlaysRpc, async () => {
    const listing = await listOverlays(await overlayRoot());
    log("overlays.discovered", {
      rootExists: listing.rootExists,
      overlays: listing.overlays.map((overlay) => overlay.name),
      issues: listing.issues.map((issue) => ({ entry: issue.entry, code: issue.code })),
    });
    return listing;
  });

  server.handle(previewCompositionRpc, async ({ role, overlays, includeText }) => {
    try {
      const composition = await compose({ role, overlays }, { overlayRoot: await overlayRoot() });
      return {
        ok: true as const,
        text: includeText ? composition.text : null,
        length: composition.length,
        sha256: composition.text ? composition.sha256 : null,
        sections: composition.sections,
      };
    } catch (error) {
      if (!(error instanceof CompositionError)) throw error;
      return { ok: false as const, errors: [{ code: error.code, message: `NorthConn: ${error.message}` }] };
    }
  });

  // Runs on disable, reload, update and remove: take the managed skills away with the plugin.
  // Overlays are never touched.
  return () => skills.stop();
}
