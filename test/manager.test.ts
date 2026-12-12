import assert from "node:assert/strict";
import { lstat, mkdir } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createSkillManager, STATE_FILE } from "../server/manager.ts";
import { list, read, sandbox, skill, userSkill } from "./helpers.ts";

let root: string;
let cleanup: () => Promise<void>;
let logs: string[];

beforeEach(async () => {
  ({ root, cleanup } = await sandbox());
  logs = [];
  await mkdir(path.join(root, ".claude"));
  await mkdir(path.join(root, ".claude-r"));
});
afterEach(() => cleanup());

const skills = [skill("northconn-a"), skill("northconn-b")];
const config = () => ({ providers: { "claude-r": { extends: "claude", env: { CLAUDE_CONFIG_DIR: path.join(root, ".claude-r") } } } });
const manager = () => createSkillManager({ skills, target: { home: root, env: {} }, log: (m) => logs.push(m) });
const agents = () => path.join(root, ".agents", "skills");

describe("createSkillManager", () => {
  it("installs at start for Codex and the default Claude directory, then links Claude providers on open", async () => {
    const m = manager();
    await m.sync();
    assert.deepEqual(await list(agents()), [STATE_FILE, "northconn-a", "northconn-b"]);
    assert.deepEqual(await list(path.join(root, ".claude", "skills")), ["northconn-a", "northconn-b"]);
    await assert.rejects(lstat(path.join(root, ".claude-r", "skills")));

    await m.sync(config());
    assert.deepEqual(await list(path.join(root, ".claude-r", "skills")), ["northconn-a", "northconn-b"]);
  });

  it("removes everything it added on stop, including links made by an earlier run", async () => {
    await userSkill(path.join(root, ".claude", "skills", "merge-train"));
    const first = manager();
    await first.sync(config());
    // A daemon restart: the new run has not seen claude-r yet when it stops.
    const second = manager();
    await second.sync();
    await second.stop();

    assert.deepEqual(await list(agents()), []);
    assert.deepEqual(await list(path.join(root, ".claude", "skills")), ["merge-train"]);
    await assert.rejects(lstat(path.join(root, ".claude-r", "skills")), "the plugin created it, so it goes too");
  });

  it("removes a link folder it created once it is empty, and keeps folders it did not create", async () => {
    await mkdir(path.join(root, ".claude", "skills"));
    const m = manager();
    await m.sync(config());
    await m.stop();
    await assert.rejects(lstat(path.join(root, ".claude-r", "skills")), "created by the plugin: removed");
    assert.deepEqual(await list(path.join(root, ".claude", "skills")), [], "pre-existing: kept");
  });

  it("keeps a folder it created when the user has put something in it since", async () => {
    const m = manager();
    await m.sync(config());
    await userSkill(path.join(root, ".claude-r", "skills", "mine"));
    await m.stop();
    assert.deepEqual(await list(path.join(root, ".claude-r", "skills")), ["mine"]);
  });

  it("ignores syncs after stop", async () => {
    const m = manager();
    await m.sync();
    await m.stop();
    await m.sync(config());
    assert.deepEqual(await list(agents()), []);
  });

  it("serializes concurrent syncs", async () => {
    const m = manager();
    await Promise.all([m.sync(config()), m.sync(config()), m.sync(), m.sync(config())]);
    assert.deepEqual(await list(agents()), [STATE_FILE, "northconn-a", "northconn-b"]);
    assert.deepEqual(await list(path.join(root, ".claude-r", "skills")), ["northconn-a", "northconn-b"]);
  });

  it("logs each conflict once and keeps the user's skill", async () => {
    await userSkill(path.join(agents(), "northconn-a"), "mine");
    const m = manager();
    await m.sync();
    await m.sync();
    assert.equal(logs.filter((l) => l.startsWith("conflict:")).length, 1);
    assert.equal(await read(path.join(agents(), "northconn-a", "SKILL.md")), "mine");
    assert.deepEqual(await list(path.join(root, ".claude", "skills")), ["northconn-b"]);
  });
});
