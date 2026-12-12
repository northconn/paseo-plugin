import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { configurationValue, METADATA_KEY, readSelection } from "../shared/contracts.ts";
import { appendOnce, createAgentHooks, type OpenRequest, type SupportLookup } from "../server/agent-hooks.ts";
import { CompositionError, compose, readConfiguration } from "../server/composition.ts";
import type { LogFields } from "../server/log.ts";
import { resolveOverlayRoot } from "../server/overlay-root.ts";
import { findRole } from "../server/roles.ts";
import { overlayText, sandbox, writeOverlay } from "./helpers.ts";

let root: string;
let cleanup: () => Promise<void>;
let logs: { event: string; fields: LogFields; level: string }[];

beforeEach(async () => {
  let base: string;
  ({ root: base, cleanup } = await sandbox());
  root = path.join(base, "overlays");
  await mkdir(root);
  await writeOverlay(root, "host", overlayText("host", "Host body."));
  await writeOverlay(root, "governance", overlayText("governance", "Governance body."));
  logs = [];
});
afterEach(() => cleanup());

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const meta = (value: unknown) => ({ [METADATA_KEY]: value, "other.plugin": { keep: true } });
const config = (role: string | null, overlays: string[]) => meta({ schemaVersion: 1, role, overlays });
const supported: SupportLookup = async (provider) => ({ provider, family: "claude", supported: true });
const hooks = (support: SupportLookup = supported) => {
  const h = createAgentHooks({
    overlayRoot: async () => root,
    pluginVersion: "0.2.0-test",
    log: (event, fields = {}, level = "info") => logs.push({ event, fields, level }),
  });
  return {
    contribution: (request: OpenRequest) => h.contribution(request, support),
    validateCreate: (metadata: Record<string, unknown> | undefined, provider = "claude-x") =>
      h.validateCreate(metadata, provider, support),
  };
};
const open = (metadata: Record<string, unknown>, over: Partial<OpenRequest> = {}): OpenRequest => ({
  agentId: "agent-1",
  provider: "claude-x",
  reason: "create",
  purpose: "interactive",
  metadata,
  capabilities: { appendSystemPrompt: true },
  ...over,
});

describe("readConfiguration", () => {
  it("returns null for agents without NorthConn metadata or with an empty selection", () => {
    assert.equal(readConfiguration({}), null);
    assert.equal(readConfiguration({ [METADATA_KEY]: null }), null);
    assert.equal(readConfiguration(config(null, [])), null);
  });

  it("accepts a role-only, overlay-only and combined configuration", () => {
    assert.deepEqual(readConfiguration(config("reviewer", [])), { schemaVersion: 1, role: "reviewer", overlays: [] });
    assert.deepEqual(readConfiguration(config(null, ["host"]))?.overlays, ["host"]);
    assert.deepEqual(readConfiguration(config("orchestrator", ["host", "governance"]))?.overlays, ["host", "governance"]);
  });

  for (const [label, value] of [
    ["a newer schema version", { schemaVersion: 2, role: "orchestrator", overlays: [] }],
    ["a missing schema version", { role: "orchestrator", overlays: [] }],
    ["an unknown field", { schemaVersion: 1, role: null, overlays: [], grant: "admin" }],
    ["a path as overlay id", { schemaVersion: 1, role: null, overlays: ["../etc"] }],
    ["repeated overlays", { schemaVersion: 1, role: null, overlays: ["host", "host"] }],
    ["a string instead of an object", "orchestrator"],
  ] as const) {
    it(`rejects ${label}`, () => {
      assert.throws(() => readConfiguration(meta(value)), (error: unknown) => error instanceof CompositionError && error.code === "invalid-configuration");
    });
  }

  it("names the schema version it does not understand", () => {
    assert.throws(() => readConfiguration(meta({ schemaVersion: 2, role: null, overlays: [] })), /schema version 2/);
  });
});

describe("configurationValue and readSelection", () => {
  it("stores null for an empty selection and round-trips a selection", () => {
    assert.equal(configurationValue(null, []), null);
    const value = configurationValue("engineer", ["host", "governance"]);
    assert.deepEqual(readSelection({ [METADATA_KEY]: value }), { role: "engineer", overlays: ["host", "governance"], error: null });
    assert.deepEqual(readSelection({ [METADATA_KEY]: { schemaVersion: 9 } }).error, "The stored NorthConn configuration is invalid.");
  });
});

describe("compose", () => {
  it("puts the role first, then overlays in the selected order, under clear headings", async () => {
    const role = findRole("orchestrator")!;
    const result = await compose({ role: "orchestrator", overlays: ["governance", "host"] }, { overlayRoot: root });
    assert.equal(
      result.text,
      `# NorthConn Agent Role: Orchestrator\n\n${role.instructions}\n\n# NorthConn Operational Overlay: GOVERNANCE label\n\nGovernance body.\n\n# NorthConn Operational Overlay: HOST label\n\nHost body.`,
    );
    assert.deepEqual(result.sections.map((s) => `${s.kind}:${s.name}`), ["role:orchestrator", "overlay:governance", "overlay:host"]);
    assert.equal(result.length, result.text.length);
    assert.equal(result.sha256, sha(result.text));
    assert.equal(result.sections[0].sha256, sha(role.instructions));
    assert.equal(result.sections[2].sha256, sha("Host body."));
  });

  it("composes overlays without a role and a role without overlays", async () => {
    assert.match((await compose({ role: null, overlays: ["host"] }, { overlayRoot: root })).text, /^# NorthConn Operational Overlay: HOST label/);
    assert.match((await compose({ role: "engineer", overlays: [] }, { overlayRoot: root })).text, /^# NorthConn Agent Role: Implementation Engineer\n\n# Role/);
  });

  it("never includes frontmatter or the overlay description", async () => {
    const { text } = await compose({ role: null, overlays: ["host"] }, { overlayRoot: root });
    assert.ok(!text.includes("description") && !text.includes("About host") && !text.includes("---"));
  });

  it("is stable for the same inputs and changes when an overlay changes", async () => {
    const first = await compose({ role: "reviewer", overlays: ["host"] }, { overlayRoot: root });
    const again = await compose({ role: "reviewer", overlays: ["host"] }, { overlayRoot: root });
    assert.equal(again.sha256, first.sha256);
    await writeOverlay(root, "host", overlayText("host", "Host body, revised."));
    const changed = await compose({ role: "reviewer", overlays: ["host"] }, { overlayRoot: root });
    assert.notEqual(changed.sha256, first.sha256);
    assert.equal(changed.sections[0].sha256, first.sections[0].sha256, "role hash unchanged");
  });

  it("injects an overlay listed twice only once", async () => {
    const { text } = await compose({ role: null, overlays: ["host", "host"] }, { overlayRoot: root });
    assert.equal(text.split("Host body.").length - 1, 1);
  });

  it("fails on an unknown role", async () => {
    await assert.rejects(compose({ role: "architect", overlays: [] }, { overlayRoot: root }), (e: unknown) => e instanceof CompositionError && e.code === "unknown-role");
  });

  it("fails naming every missing or invalid selected overlay", async () => {
    await writeFile(path.join(root, "host", "OVERLAY.md"), "no frontmatter");
    await assert.rejects(
      compose({ role: null, overlays: ["host", "removed", "governance"] }, { overlayRoot: root }),
      (e: unknown) => e instanceof CompositionError && e.code === "overlay-unavailable" && /"host"/.test(e.message) && /"removed"/.test(e.message) && !/"governance"/.test(e.message),
    );
  });
});

describe("agent hooks", () => {
  it("adds nothing for agents without a NorthConn configuration", async () => {
    assert.equal(await hooks().contribution(open({})), null);
    assert.equal(await hooks().contribution(open(config(null, []))), null);
    await hooks().validateCreate(undefined);
    assert.deepEqual(logs, []);
  });

  it("returns the composition on open and logs evidence without instruction text", async () => {
    const text = await hooks().contribution(open(config("reviewer", ["host"])));
    assert.match(text!, /^# NorthConn Agent Role: Independent Reviewer/);
    const [entry] = logs;
    assert.equal(entry.event, "composition.succeeded");
    assert.deepEqual(
      { ...entry.fields, roleSha256: typeof entry.fields.roleSha256, composedSha256: entry.fields.composedSha256 === sha(text!) },
      {
        phase: "open",
        agentId: "agent-1",
        provider: "claude-x",
        reason: "create",
        pluginVersion: "0.2.0-test",
        role: "reviewer",
        overlays: ["host"],
        roleSha256: "string",
        overlaySha256: { host: sha("Host body.") },
        composedSha256: true,
        length: text!.length,
      },
    );
    assert.ok(!JSON.stringify(logs).includes("Host body"), "no instruction content in logs");
  });

  it("skips history-only opens", async () => {
    assert.equal(await hooks().contribution(open(config("reviewer", []), { purpose: "history" })), null);
  });

  it("fails the open with an explicit error when a selected overlay was removed", async () => {
    await rm(path.join(root, "host"), { recursive: true });
    await assert.rejects(hooks().contribution(open(config("reviewer", ["host"]))), /^Error: NorthConn: .*"host": not found/);
    assert.equal(logs[0].event, "composition.failed");
    assert.equal(logs[0].level, "error");
  });

  it("fails the open when the provider does not apply plugin instructions", async () => {
    await assert.rejects(
      hooks().contribution(open(config("reviewer", []), { capabilities: { appendSystemPrompt: false } })),
      /does not apply plugin system instructions/,
    );
    assert.equal(logs[0].event, "provider.unsupported");
  });

  it("does not fail an unconfigured agent on a provider without support", async () => {
    assert.equal(await hooks().contribution(open({}, { capabilities: { appendSystemPrompt: false } })), null);
  });

  it("fails the open on a provider not verified to deliver instructions, even when Paseo reports support", async () => {
    const refuse: SupportLookup = async (provider) => ({ provider, family: provider, supported: false });
    await assert.rejects(
      hooks(refuse).contribution(open(config("engineer", ["host"]), { provider: "deepseek-harness" })),
      /^Error: NorthConn: the provider "deepseek-harness" is not verified to deliver NorthConn instructions/,
    );
    assert.equal(logs[0].event, "provider.unsupported");
    assert.equal(logs[0].fields.provider, "deepseek-harness");
  });

  it("rejects a creation on an unverified provider before composing, and ignores unconfigured agents", async () => {
    let asked = 0;
    const refuse: SupportLookup = async (provider) => (asked++, { provider, family: provider, supported: false });
    await assert.rejects(hooks(refuse).validateCreate(config("engineer", []), "pi"), /NorthConn: the provider "pi" is not verified/);
    assert.equal(logs[0].event, "provider.unsupported");
    await hooks(refuse).validateCreate({}, "pi");
    assert.equal(await hooks(refuse).contribution(open({}, { provider: "pi" })), null);
    assert.equal(asked, 1, "the configuration is only read for configured agents");
  });

  it("fails closed when the provider support cannot be determined", async () => {
    const broken: SupportLookup = async () => { throw new Error("config unavailable"); };
    await assert.rejects(hooks(broken).validateCreate(config("engineer", []), "claude-x"), /config unavailable/);
    await assert.rejects(hooks(broken).contribution(open(config("engineer", []))), /config unavailable/);
  });

  it("fails the open on an invalid stored configuration", async () => {
    await assert.rejects(hooks().contribution(open(meta({ schemaVersion: 1, role: "x/../y", overlays: [] }))), /^Error: NorthConn: the configuration stored on this agent is invalid/);
  });

  it("rejects a creation whose configuration cannot be composed, and accepts a valid one", async () => {
    await assert.rejects(hooks().validateCreate(config("orchestrator", ["missing"])), /NorthConn: .*"missing"/);
    await hooks().validateCreate(config("orchestrator", ["host"]));
    assert.deepEqual(logs.map((l) => l.event), ["configuration.rejected", "configuration.validated"]);
  });

  it("recomposes from current files on every open", async () => {
    const h = hooks();
    const first = await h.contribution(open(config(null, ["host"]), { reason: "create" }));
    await writeOverlay(root, "host", overlayText("host", "Updated host body."));
    const second = await h.contribution(open(config(null, ["host"]), { reason: "refresh" }));
    assert.match(first!, /Host body\./);
    assert.match(second!, /Updated host body\./);
    assert.doesNotMatch(second!, /^Host body\.$/m);
  });
});

describe("appendOnce", () => {
  it("appends after other contributions and never twice", () => {
    assert.deepEqual(appendOnce(undefined, "a"), ["a"]);
    assert.deepEqual(appendOnce(["other"], "a"), ["other", "a"]);
    assert.deepEqual(appendOnce(["other", "a"], "a"), ["other", "a"]);
  });
});

describe("resolveOverlayRoot", () => {
  it("defaults to ~/.agents/overlays and expands ~/", () => {
    assert.equal(resolveOverlayRoot("", "/home/u"), "/home/u/.agents/overlays");
    assert.equal(resolveOverlayRoot(undefined, "/home/u"), "/home/u/.agents/overlays");
    assert.equal(resolveOverlayRoot("~/ops/overlays", "/home/u"), "/home/u/ops/overlays");
    assert.equal(resolveOverlayRoot("/srv/overlays/", "/home/u"), "/srv/overlays/");
    assert.equal(resolveOverlayRoot("relative", "/home/u"), "relative");
  });
});
