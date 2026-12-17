import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SOFA_MCP_DEFAULT_URL, sofaMcpSettings } from "../shared/contracts.ts";
import type { LogFields, Logger } from "../server/log.ts";
import {
  allowedSofaMcpUrl,
  attachSofaMcp,
  resolveSofaMcpServers,
  sofaMcpEntry,
  sofaMcpUrlRejection,
  type SofaMcpLaunch,
} from "../server/sofa-mcp.ts";

describe("SoFa MCP attachment", () => {
  it("builds the HTTP entry with the default URL", () => {
    assert.deepEqual(sofaMcpEntry(SOFA_MCP_DEFAULT_URL), {
      type: "http",
      url: "https://mcp.northconn.com/mcp",
    });
  });

  it("attaches sofa without touching the other servers", () => {
    const docs = { type: "http", url: "https://docs.test" } as const;
    const out = attachSofaMcp({ docs }, SOFA_MCP_DEFAULT_URL);
    assert.equal(out.docs, docs);
    assert.deepEqual(out.sofa, { type: "http", url: SOFA_MCP_DEFAULT_URL });
  });

  it("never overrides a sofa entry the person configured", () => {
    const own = { type: "sse", url: "https://own.example/mcp" } as const;
    const out = attachSofaMcp({ sofa: own }, SOFA_MCP_DEFAULT_URL);
    assert.equal(out.sofa, own);
  });

  it("defaults the setting url to SoFa's MCP server", () => {
    const parsed = sofaMcpSettings.schema.parse({});
    assert.equal(parsed.url, SOFA_MCP_DEFAULT_URL);
  });
});

describe("SoFa MCP URL allowlist", () => {
  it("accepts the default URL", () => {
    assert.equal(allowedSofaMcpUrl(SOFA_MCP_DEFAULT_URL), true);
    assert.equal(sofaMcpUrlRejection(SOFA_MCP_DEFAULT_URL), null);
  });

  it("rejects a non-https scheme", () => {
    assert.equal(allowedSofaMcpUrl("http://mcp.northconn.com/mcp"), false);
    assert.equal(allowedSofaMcpUrl("file:///etc/passwd"), false);
  });

  it("rejects another https host", () => {
    assert.equal(allowedSofaMcpUrl("https://evil.example/mcp"), false);
  });

  it("rejects a URL with a username or password", () => {
    assert.equal(allowedSofaMcpUrl("https://evil@mcp.northconn.com/mcp"), false);
    assert.equal(allowedSofaMcpUrl("https://evil:pass@mcp.northconn.com/mcp"), false);
  });

  it("rejects a lookalike host", () => {
    assert.equal(allowedSofaMcpUrl("https://mcp.northconn.com.evil.tld/mcp"), false);
  });

  it("rejects something that is not a URL", () => {
    assert.equal(allowedSofaMcpUrl("not a url"), false);
    assert.equal(sofaMcpUrlRejection("not a url"), "not a URL");
  });
});

function interactiveLaunch(over: Partial<SofaMcpLaunch> = {}): SofaMcpLaunch {
  return {
    purpose: "interactive",
    background: false,
    acceptsMcpServers: true,
    mcpServers: {},
    ...over,
  };
}

function capturingLogger() {
  const events: { event: string; fields?: LogFields; level?: "info" | "error" }[] = [];
  const log: Logger = (event, fields, level) => {
    events.push({ event, fields, level });
  };
  return { log, events };
}

describe("SoFa MCP resolution", () => {
  it("attaches the default when the setting is unready", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), { family: async () => "claude",
      readUrl: async () => undefined, log });
    assert.deepEqual(out.sofa, { type: "http", url: SOFA_MCP_DEFAULT_URL });
  });

  it("uses an allowed configured URL", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readUrl: async () => "https://mcp.northconn.com/custom",
      log,
    });
    assert.deepEqual(out.sofa, { type: "http", url: "https://mcp.northconn.com/custom" });
  });

  it("attaches the normalized form, not the raw backslash string", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readUrl: async () => "https://mcp.northconn.com\\@evil.example/mcp",
      log,
    });
    assert.deepEqual(out.sofa, { type: "http", url: "https://mcp.northconn.com/@evil.example/mcp" });
  });

  it("attaches the normalized form of a URL with an embedded newline", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readUrl: async () => "https://mcp.north\nconn.com/mcp",
      log,
    });
    assert.deepEqual(out.sofa, { type: "http", url: "https://mcp.northconn.com/mcp" });
  });

  it("attaches the normalized form of a URL with a leading space", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readUrl: async () => " https://mcp.northconn.com/mcp",
      log,
    });
    assert.deepEqual(out.sofa, { type: "http", url: "https://mcp.northconn.com/mcp" });
  });

  it("falls back to the default on a malformed setting, logging the rejection", async () => {
    const { log, events } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readUrl: async () => "https://evil.example/mcp",
      log,
    });
    assert.deepEqual(out.sofa, { type: "http", url: SOFA_MCP_DEFAULT_URL });
    assert.equal(events.length, 1);
    assert.equal(events[0].event, "sofa-mcp.url.rejected");
  });

  it("falls back to the default when reading the setting throws", async () => {
    const { log, events } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readUrl: async () => {
        throw new Error("boom");
      },
      log,
    });
    assert.deepEqual(out.sofa, { type: "http", url: SOFA_MCP_DEFAULT_URL });
    assert.equal(events[0].event, "sofa-mcp.settings.failed");
  });

  it("falls back to the default when reading the setting times out", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readUrl: () => Promise.reject(new Error("timed out after 10000 ms")),
      log,
    });
    assert.deepEqual(out.sofa, { type: "http", url: SOFA_MCP_DEFAULT_URL });
  });

  it("never overrides a person's own sofa entry in the request", async () => {
    const own = { type: "sse", url: "https://own.example/mcp" } as const;
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch({ mcpServers: { sofa: own } }), {
      family: async () => "claude",
      readUrl: async () => "https://mcp.northconn.com/custom",
      log,
    });
    assert.equal(out.sofa, own);
  });

  it("skips a history open", async () => {
    const docs = { type: "http", url: "https://docs.test" } as const;
    const { log, events } = capturingLogger();
    const out = await resolveSofaMcpServers(
      interactiveLaunch({ purpose: "history", mcpServers: { docs } }),
      { family: async () => "claude",
      readUrl: async () => "https://mcp.northconn.com/custom", log },
    );
    assert.deepEqual(out, { docs });
    assert.equal("sofa" in out, false);
    assert.equal(events.length, 0);
  });

  it("skips a background helper", async () => {
    const { log, events } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch({ background: true }), {
      family: async () => "claude",
      readUrl: async () => "https://mcp.northconn.com/custom",
      log,
    });
    assert.deepEqual(out, {});
    assert.equal("sofa" in out, false);
    assert.equal(events.length, 0);
  });

  it("skips a provider that does not accept MCP servers", async () => {
    const { log, events } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch({ acceptsMcpServers: false }), {
      family: async () => "claude",
      readUrl: async () => "https://mcp.northconn.com/custom",
      log,
    });
    assert.deepEqual(out, {});
    assert.equal("sofa" in out, false);
    assert.equal(events.length, 0);
  });

  it("attaches to a codex provider", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "codex",
      readUrl: async () => undefined,
      log,
    });
    assert.deepEqual(out, { sofa: { type: "http", url: SOFA_MCP_DEFAULT_URL } });
  });

  it("leaves a provider outside the claude and codex families without the server", async () => {
    // DeepSeek Harness cannot run SoFa's OAuth and rejects the whole session when an MCP
    // server fails to connect; a trusted provider is no exception.
    const { log, events } = capturingLogger();
    const own = { type: "http" as const, url: "http://127.0.0.1:6767/mcp/agents" };
    const out = await resolveSofaMcpServers(interactiveLaunch({ mcpServers: { paseo: own } }), {
      family: async () => "deepseek-harness",
      readUrl: async () => "https://mcp.northconn.com/custom",
      log,
    });
    assert.deepEqual(out, { paseo: own });
    assert.deepEqual(events, [{ event: "sofa-mcp.skipped", fields: { family: "deepseek-harness" }, level: undefined }]);
  });

  it("leaves the server off when the family cannot be read, and logs it", async () => {
    const { log, events } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: () => Promise.reject(new Error("timed out after 10000 ms")),
      readUrl: async () => undefined,
      log,
    });
    assert.deepEqual(out, {});
    assert.equal(events.length, 1);
    assert.equal(events[0].event, "sofa-mcp.family.failed");
    assert.equal(events[0].level, "error");
  });

  it("does not read the family for a launch that never gets the server", async () => {
    const { log } = capturingLogger();
    let reads = 0;
    const family = async () => {
      reads += 1;
      return "claude";
    };
    await resolveSofaMcpServers(interactiveLaunch({ purpose: "history" }), { family, readUrl: async () => undefined, log });
    await resolveSofaMcpServers(interactiveLaunch({ background: true }), { family, readUrl: async () => undefined, log });
    await resolveSofaMcpServers(interactiveLaunch({ acceptsMcpServers: false }), { family, readUrl: async () => undefined, log });
    assert.equal(reads, 0);
  });
});

describe("SoFa MCP installation URL from the environment", () => {
  it("uses the env URL when it is set and valid, without the host allowlist", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readEnvUrl: async () => "https://mcp.dev.invalid/mcp",
      readUrl: async () => "https://mcp.northconn.com/custom",
      log,
    });
    assert.deepEqual(out, { sofa: { type: "http", url: "https://mcp.dev.invalid/mcp" } });
  });

  it("attaches the normalized env URL", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readEnvUrl: async () => " https://MCP.Dev.Invalid/mcp?x=1 ",
      readUrl: async () => undefined,
      log,
    });
    assert.deepEqual(out, { sofa: { type: "http", url: "https://mcp.dev.invalid/mcp?x=1" } });
  });

  it("ignores the host-scope setting when the env is set, logging it once per logger", async () => {
    const { log, events } = capturingLogger();
    let settingReads = 0;
    const deps = {
      family: async () => "claude",
      readEnvUrl: async () => "https://mcp.dev.invalid/mcp",
      readUrl: async () => {
        settingReads += 1;
        return "https://mcp.northconn.com/custom";
      },
      log,
    };
    const first = await resolveSofaMcpServers(interactiveLaunch(), deps);
    const second = await resolveSofaMcpServers(interactiveLaunch(), deps);
    assert.deepEqual(first, { sofa: { type: "http", url: "https://mcp.dev.invalid/mcp" } });
    assert.deepEqual(second, first);
    assert.equal(settingReads, 0);
    const override = events.filter((event) => event.event === "sofa-mcp.env.overrides-setting");
    assert.equal(override.length, 1);
    assert.deepEqual(override[0].fields, { hostname: "mcp.dev.invalid" });
  });

  for (const [label, value, reason] of [
    ["http scheme", "http://mcp.dev.invalid/mcp", "protocol http:"],
    ["userinfo", "https://user:pass@mcp.dev.invalid/mcp", "userinfo not allowed"],
    ["garbage", "not a URL", "not a URL"],
  ] as const) {
    it(`attaches no sofa server for an env with ${label}, and never falls back`, async () => {
      const { log, events } = capturingLogger();
      const own = { type: "http" as const, url: "https://docs.test" };
      let settingReads = 0;
      const out = await resolveSofaMcpServers(interactiveLaunch({ mcpServers: { docs: own } }), {
        family: async () => "claude",
        readEnvUrl: async () => value,
        readUrl: async () => {
          settingReads += 1;
          return "https://mcp.northconn.com/custom";
        },
        log,
      });
      assert.deepEqual(out, { docs: own });
      assert.equal("sofa" in out, false);
      assert.equal(settingReads, 0);
      assert.equal(events.some((event) => event.event === "sofa-mcp.env.rejected"), true);
      assert.deepEqual(
        events.find((event) => event.event === "sofa-mcp.env.rejected")?.fields,
        { reason },
      );
      if (value.includes("://")) {
        assert.equal(events.some((event) => JSON.stringify(event.fields ?? {}).includes(value)), false);
      }
      assert.equal(events.some((event) => JSON.stringify(event.fields ?? {}).includes("user:pass")), false);
    });
  }

  it("keeps today's behavior when the env is an empty string", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readEnvUrl: async () => "",
      readUrl: async () => "https://mcp.northconn.com/custom",
      log,
    });
    assert.deepEqual(out, { sofa: { type: "http", url: "https://mcp.northconn.com/custom" } });
  });

  it("keeps today's default when the env is unset", async () => {
    const { log } = capturingLogger();
    const out = await resolveSofaMcpServers(interactiveLaunch(), {
      family: async () => "claude",
      readEnvUrl: async () => undefined,
      readUrl: async () => undefined,
      log,
    });
    assert.deepEqual(out, { sofa: { type: "http", url: SOFA_MCP_DEFAULT_URL } });
  });

  it("keeps history, background and non-MCP launches unchanged and never reads the env", async () => {
    const { log, events } = capturingLogger();
    let envReads = 0;
    const readEnvUrl = async () => {
      envReads += 1;
      return "https://mcp.dev.invalid/mcp";
    };
    const docs = { type: "http", url: "https://docs.test" } as const;
    assert.deepEqual(
      await resolveSofaMcpServers(interactiveLaunch({ purpose: "history", mcpServers: { docs } }), {
        family: async () => "claude",
        readEnvUrl,
        readUrl: async () => undefined,
        log,
      }),
      { docs },
    );
    assert.deepEqual(
      await resolveSofaMcpServers(interactiveLaunch({ background: true }), {
        family: async () => "claude",
        readEnvUrl,
        readUrl: async () => undefined,
        log,
      }),
      {},
    );
    assert.deepEqual(
      await resolveSofaMcpServers(interactiveLaunch({ acceptsMcpServers: false }), {
        family: async () => "claude",
        readEnvUrl,
        readUrl: async () => undefined,
        log,
      }),
      {},
    );
    assert.equal(envReads, 0);
    assert.equal(events.length, 0);
  });

  it("gives a deepseek family nothing, even when the env is set", async () => {
    const { log, events } = capturingLogger();
    let envReads = 0;
    const own = { type: "http" as const, url: "http://127.0.0.1:6767/mcp/agents" };
    const out = await resolveSofaMcpServers(interactiveLaunch({ mcpServers: { paseo: own } }), {
      family: async () => "deepseek-harness",
      readEnvUrl: async () => {
        envReads += 1;
        return "https://mcp.dev.invalid/mcp";
      },
      readUrl: async () => "https://mcp.northconn.com/custom",
      log,
    });
    assert.deepEqual(out, { paseo: own });
    assert.equal(envReads, 0);
    assert.deepEqual(events, [{ event: "sofa-mcp.skipped", fields: { family: "deepseek-harness" }, level: undefined }]);
  });
});
