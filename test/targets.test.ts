import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { claudeSkillDirs, skillsHome, type TargetEnvironment } from "../server/targets.ts";

const home = "/home/user";
const existing = new Set([
  "/home/user/.claude",
  "/home/user/.claude-team",
  "/home/user/.claude-alt",
  "/srv/claude-shared",
]);
const target = (env: Record<string, string> = {}): TargetEnvironment => ({
  home,
  env,
  isDirectory: (p) => existing.has(p),
});

// Shaped like the providers section of `paseo.config.get()`.
const config = {
  providers: {
    "claude-v": { extends: "claude", label: "Claude - default", env: { ANTHROPIC_API_KEY: "secret" } },
    "claude-r": { extends: "claude", env: { CLAUDE_CONFIG_DIR: "/home/user/.claude-team" } },
    "claude-w": { extends: "claude", env: { CLAUDE_CONFIG_DIR: "~/.claude-alt", ANTHROPIC_BASE_URL: "https://x" } },
    "claude-w2": { extends: "claude-w", env: { CLAUDE_CONFIG_DIR: "/srv/claude-shared" } },
    codex: { label: "Codex" },
    "codex-alt": { extends: "codex", env: { CLAUDE_CONFIG_DIR: "/home/user/.not-claude" } },
    "claude-off": { extends: "claude", enabled: false, env: { CLAUDE_CONFIG_DIR: "/srv/claude-shared-off" } },
    "claude-missing": { extends: "claude", env: { CLAUDE_CONFIG_DIR: "/home/user/.claude-not-created" } },
    "claude-relative": { extends: "claude", env: { CLAUDE_CONFIG_DIR: "relative/dir" } },
    loop: { extends: "loop" },
  },
};

describe("skillsHome", () => {
  it("is ~/.agents/skills, which Codex reads", () => {
    assert.equal(skillsHome(target()), path.join(home, ".agents", "skills"));
  });
});

describe("claudeSkillDirs", () => {
  it("returns the default Claude configuration directory without daemon config", () => {
    assert.deepEqual(claudeSkillDirs(undefined, target()), ["/home/user/.claude/skills"]);
  });

  it("follows the daemon's own CLAUDE_CONFIG_DIR for the default", () => {
    assert.deepEqual(claudeSkillDirs(undefined, target({ CLAUDE_CONFIG_DIR: "/srv/claude-shared" })), [
      "/srv/claude-shared/skills",
    ]);
  });

  it("adds each Claude provider's configuration directory, once", () => {
    assert.deepEqual(claudeSkillDirs(config, target()), [
      "/home/user/.claude/skills",
      "/home/user/.claude-team/skills",
      "/home/user/.claude-alt/skills",
      "/srv/claude-shared/skills",
    ]);
  });

  it("ignores non-Claude providers, disabled providers, relative paths and directories that do not exist", () => {
    const dirs = claudeSkillDirs(config, target());
    for (const dir of ["/home/user/.not-claude", "/srv/claude-shared-off", "/home/user/.claude-not-created"]) {
      assert.ok(!dirs.includes(path.join(dir, "skills")), dir);
    }
    assert.ok(!dirs.some((dir) => dir.includes("relative")));
  });

  it("tolerates malformed configuration", () => {
    for (const bad of [null, 42, "x", { providers: null }, { providers: [] }, { providers: { a: 1 } }]) {
      assert.deepEqual(claudeSkillDirs(bad, target()), ["/home/user/.claude/skills"]);
    }
  });
});
