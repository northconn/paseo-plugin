import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTrustedProviders, providerFamily, providerId, providerSupport, unsupportedMessage, VERIFIED_FAMILIES } from "../server/providers.ts";

const daemonConfig = {
  providers: {
    "claude-a": { extends: "claude", label: "Claude A", env: { SECRET: "never-read" } },
    "claude-b": { extends: "claude-a" },
    codex: { label: "Codex" },
    "codex-alt": { extends: "codex" },
    loop1: { extends: "loop2" },
    loop2: { extends: "loop1" },
    odd: { extends: 42 },
  },
};

describe("providers", () => {
  it("verifies only the claude and codex families", () => {
    assert.deepEqual([...VERIFIED_FAMILIES], ["claude", "codex"]);
  });

  it("strips a model suffix from the provider id", () => {
    assert.equal(providerId("claude-a/claude-opus-5-5"), "claude-a");
    assert.equal(providerId('deepseek-harness/["deepseek-official","deepseek-flash"]'), "deepseek-harness");
    assert.equal(providerId("codex"), "codex");
  });

  it("follows extends chains to the built-in family", () => {
    const providers = daemonConfig.providers;
    assert.equal(providerFamily("claude-b", providers), "claude");
    assert.equal(providerFamily("codex-alt", providers), "codex");
    assert.equal(providerFamily("claude", providers), "claude");
    assert.equal(providerFamily("deepseek-harness", providers), "deepseek-harness");
    assert.equal(providerFamily("odd", providers), "odd");
  });

  it("stops on cycles", () => {
    assert.ok(["loop1", "loop2"].includes(providerFamily("loop1", daemonConfig.providers)));
  });

  it("supports built-ins and their extensions, and refuses everything else", () => {
    for (const id of ["claude", "codex", "claude-a", "claude-b/model", "codex-alt"]) {
      assert.equal(providerSupport(id, daemonConfig).supported, true, id);
    }
    for (const id of ["deepseek-harness", "copilot", "pi", "opencode", "loop1", "odd"]) {
      assert.equal(providerSupport(id, daemonConfig).supported, false, id);
    }
    assert.deepEqual(providerSupport("claude-b/x", daemonConfig), { provider: "claude-b", family: "claude", supported: true });
  });

  it("tolerates a missing or malformed configuration", () => {
    assert.equal(providerSupport("claude", undefined).supported, true);
    assert.equal(providerSupport("claude-a", null).supported, false);
    assert.equal(providerSupport("claude-a", { providers: [] }).supported, false);
  });

  it("names the provider and the supported families in the refusal", () => {
    const message = unsupportedMessage("deepseek-harness");
    assert.match(message, /"deepseek-harness"/);
    assert.match(message, /claude and codex/);
  });

  it("parses the trusted providers setting", () => {
    assert.deepEqual(parseTrustedProviders(""), []);
    assert.deepEqual(parseTrustedProviders(" deepseek-harness, pi\nopencode  pi "), ["deepseek-harness", "pi", "opencode"]);
  });

  it("supports trusted providers and providers that extend a trusted one", () => {
    const config = { providers: { "dsh-alt": { extends: "deepseek-harness" } } };
    assert.equal(providerSupport("deepseek-harness", config).supported, false);
    assert.equal(providerSupport("deepseek-harness", config, ["deepseek-harness"]).supported, true);
    assert.equal(providerSupport('deepseek-harness/["a","b"]', config, ["deepseek-harness"]).supported, true);
    assert.equal(providerSupport("dsh-alt", config, ["deepseek-harness"]).supported, true);
    assert.equal(providerSupport("pi", config, ["deepseek-harness"]).supported, false);
  });

  it("mentions the trusted providers setting in the refusal", () => {
    assert.match(unsupportedMessage("pi"), /Trusted providers/);
  });
});
