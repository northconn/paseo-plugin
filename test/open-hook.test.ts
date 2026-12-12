import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PluginHookRequests } from "@getpaseo/plugin/server";

import { openWithSofaMcp, type OpenHookDeps } from "../server/open-hook.ts";
import type { SofaMcpLaunch } from "../server/sofa-mcp.ts";

type OpenRequest = PluginHookRequests["agent.open.before"];

const launch: OpenRequest = {
  agentId: "a1",
  workspaceId: null,
  provider: "deepseek-harness",
  cwd: "/tmp",
  reason: "resume",
  purpose: "interactive",
  title: null,
  background: false,
  labels: {},
  metadata: {},
  capabilities: { tools: true, disabledTools: [], appendSystemPrompt: true, mcpServers: true },
  tools: [],
  env: {},
  mcpServers: {},
};

const sofa = { sofa: { type: "http" as const, url: "https://mcp.northconn.com/mcp" } };

describe("agent.open.before", () => {
  it("never attaches the SoFa server when the provider is refused", async () => {
    let resolved = 0;
    const deps: OpenHookDeps = {
      contribution: async () => {
        throw new Error("NorthConn: the provider \"deepseek-harness\" does not deliver plugin instructions");
      },
      support: async () => ({ provider: "deepseek-harness", family: "deepseek-harness", supported: false }),
      resolveMcpServers: async () => {
        resolved += 1;
        return sofa;
      },
    };

    await assert.rejects(openWithSofaMcp(launch, deps), /does not deliver plugin instructions/);
    assert.equal(resolved, 0, "the attachment must not even be resolved for a refused provider");
  });

  it("attaches the SoFa server after the instructions were resolved", async () => {
    const seen: SofaMcpLaunch[] = [];
    const deps: OpenHookDeps = {
      contribution: async () => "role text",
      support: async () => ({ provider: "claude", family: "claude", supported: true }),
      resolveMcpServers: async (l) => {
        seen.push(l);
        return sofa;
      },
    };

    const out = await openWithSofaMcp(launch, deps);
    assert.deepEqual(out.appendSystemPrompt, ["role text"]);
    assert.deepEqual(out.mcpServers, sofa);
    assert.deepEqual(seen, [
      { purpose: "interactive", background: false, acceptsMcpServers: true, mcpServers: {} },
    ]);
  });

  it("still attaches the SoFa server when the agent has no NorthConn configuration", async () => {
    const deps: OpenHookDeps = {
      contribution: async () => null,
      support: async () => ({ provider: "claude", family: "claude", supported: true }),
      resolveMcpServers: async () => sofa,
    };

    const out = await openWithSofaMcp(launch, deps);
    assert.equal(out.appendSystemPrompt, undefined);
    assert.deepEqual(out.mcpServers, sofa);
  });
});
