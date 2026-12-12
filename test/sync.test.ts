import assert from "node:assert/strict";
import { lstat, readlink, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  installSkills,
  isManagedDir,
  linkSkills,
  MARKER_FILE,
  removeAll,
  type SyncEvent,
  unlinkSkills,
} from "../server/sync.ts";
import { list, read, sandbox, skill, userLink, userSkill } from "./helpers.ts";

let root: string;
let cleanup: () => Promise<void>;
let home: string;
let claude: string;

beforeEach(async () => {
  ({ root, cleanup } = await sandbox());
  home = path.join(root, ".agents", "skills");
  claude = path.join(root, ".claude", "skills");
});
afterEach(() => cleanup());

const actions = (events: SyncEvent[]) => events.map((e) => `${e.action}:${path.basename(e.path)}`);

describe("installSkills", () => {
  it("installs each skill with its files and an ownership marker", async () => {
    const events: SyncEvent[] = [];
    const names = await installSkills(home, [skill("northconn-a", "A", { "refs/x.md": "X" }), skill("northconn-b")], events);
    assert.deepEqual(names, ["northconn-a", "northconn-b"]);
    assert.deepEqual(actions(events), ["installed:northconn-a", "installed:northconn-b"]);
    assert.match(await read(path.join(home, "northconn-a", "SKILL.md")), /A/);
    assert.equal(await read(path.join(home, "northconn-a", "refs", "x.md")), "X");
    assert.ok(await isManagedDir(path.join(home, "northconn-a")));
    assert.deepEqual(await list(home), ["northconn-a", "northconn-b"]);
  });

  it("is idempotent: a second run changes nothing and duplicates nothing", async () => {
    await installSkills(home, [skill("northconn-a")]);
    const before = await stat(path.join(home, "northconn-a", "SKILL.md"));
    const events: SyncEvent[] = [];
    await installSkills(home, [skill("northconn-a")], events);
    assert.deepEqual(actions(events), ["unchanged:northconn-a"]);
    const after = await stat(path.join(home, "northconn-a", "SKILL.md"));
    assert.equal(after.mtimeMs, before.mtimeMs);
    assert.deepEqual(await list(home), ["northconn-a"]);
  });

  it("replaces a managed skill in place when its content changes (upgrade)", async () => {
    await installSkills(home, [skill("northconn-a", "v1", { "old.md": "old" })]);
    const events: SyncEvent[] = [];
    await installSkills(home, [skill("northconn-a", "v2")], events);
    assert.deepEqual(actions(events), ["updated:northconn-a"]);
    assert.match(await read(path.join(home, "northconn-a", "SKILL.md")), /v2/);
    assert.deepEqual(await list(path.join(home, "northconn-a")), [MARKER_FILE, "SKILL.md"]);
    assert.deepEqual(await list(home), ["northconn-a"], "no staging or retired folders left behind");
  });

  it("restores a managed skill whose files were edited on disk", async () => {
    await installSkills(home, [skill("northconn-a", "canonical")]);
    await writeFile(path.join(home, "northconn-a", "SKILL.md"), "edited");
    const events: SyncEvent[] = [];
    await installSkills(home, [skill("northconn-a", "canonical")], events);
    assert.deepEqual(actions(events), ["updated:northconn-a"]);
    assert.match(await read(path.join(home, "northconn-a", "SKILL.md")), /canonical/);
  });

  it("never overwrites an existing skill it does not own", async () => {
    await userSkill(path.join(home, "northconn-a"), "mine");
    const events: SyncEvent[] = [];
    const names = await installSkills(home, [skill("northconn-a")], events);
    assert.deepEqual(names, []);
    assert.deepEqual(actions(events), ["conflict:northconn-a"]);
    assert.equal(await read(path.join(home, "northconn-a", "SKILL.md")), "mine");
  });

  it("treats a forged or foreign marker as not owned", async () => {
    await userSkill(path.join(home, "northconn-a"), "mine");
    await writeFile(path.join(home, "northconn-a", MARKER_FILE), JSON.stringify({ version: 1, owner: "someone-else", files: {} }));
    const events: SyncEvent[] = [];
    await installSkills(home, [skill("northconn-a")], events);
    assert.deepEqual(actions(events), ["conflict:northconn-a"]);
    assert.equal(await read(path.join(home, "northconn-a", "SKILL.md")), "mine");
  });

  it("removes managed skills that left the set, and only those", async () => {
    await installSkills(home, [skill("northconn-a"), skill("northconn-old")]);
    await userSkill(path.join(home, "paseo"), "paseo skill");
    await userSkill(path.join(home, "northconn-user"), "user skill with our prefix");
    const events: SyncEvent[] = [];
    await installSkills(home, [skill("northconn-a")], events);
    assert.deepEqual(actions(events), ["unchanged:northconn-a", "removed:northconn-old"]);
    assert.deepEqual(await list(home), ["northconn-a", "northconn-user", "paseo"]);
  });

  it("rejects skill file paths that escape the skill folder", async () => {
    await assert.rejects(installSkills(home, [skill("northconn-a", "x", { "../evil.md": "x" })]), /Unsafe/);
    assert.deepEqual(await list(home), []);
  });
});

describe("linkSkills", () => {
  it("links each managed skill into a Claude skills folder, creating the folder", async () => {
    const names = await installSkills(home, [skill("northconn-a"), skill("northconn-b")]);
    const events: SyncEvent[] = [];
    await linkSkills(claude, home, names, events);
    assert.deepEqual(actions(events), ["linked:northconn-a", "linked:northconn-b"]);
    assert.ok((await lstat(path.join(claude, "northconn-a"))).isSymbolicLink());
    assert.equal(await readlink(path.join(claude, "northconn-a")), path.join(home, "northconn-a"));
    assert.match(await read(path.join(claude, "northconn-a", "SKILL.md")), /northconn-a body/);
  });

  it("is idempotent", async () => {
    const names = await installSkills(home, [skill("northconn-a")]);
    await linkSkills(claude, home, names);
    const events: SyncEvent[] = [];
    await linkSkills(claude, home, names, events);
    assert.deepEqual(events, []);
    assert.deepEqual(await list(claude), ["northconn-a"]);
  });

  it("leaves existing user skills and user links alone and reports name clashes", async () => {
    const names = await installSkills(home, [skill("northconn-a"), skill("northconn-b")]);
    await userSkill(path.join(home, "paseo-plugin"));
    await userLink(path.join(claude, "paseo-plugin"), path.join(home, "paseo-plugin"));
    await userSkill(path.join(claude, "northconn-a"), "user copy");
    await userLink(path.join(claude, "northconn-b"), path.join(root, "elsewhere"));
    const events: SyncEvent[] = [];
    await linkSkills(claude, home, names, events);
    assert.deepEqual(actions(events), ["conflict:northconn-a", "conflict:northconn-b"]);
    assert.equal(await read(path.join(claude, "northconn-a", "SKILL.md")), "user copy");
    assert.equal(await readlink(path.join(claude, "northconn-b")), path.join(root, "elsewhere"));
    assert.equal(await readlink(path.join(claude, "paseo-plugin")), path.join(home, "paseo-plugin"));
  });

  it("drops links to skills that were removed from the set", async () => {
    await linkSkills(claude, home, await installSkills(home, [skill("northconn-a"), skill("northconn-old")]));
    const names = await installSkills(home, [skill("northconn-a")]);
    const events: SyncEvent[] = [];
    await linkSkills(claude, home, names, events);
    assert.deepEqual(actions(events), ["unlinked:northconn-old"]);
    assert.deepEqual(await list(claude), ["northconn-a"]);
  });

  it("does not link a skill whose managed folder lost to a user skill", async () => {
    await userSkill(path.join(home, "northconn-a"), "mine");
    const names = await installSkills(home, [skill("northconn-a")]);
    await linkSkills(claude, home, names);
    assert.deepEqual(await list(claude), []);
  });
});

describe("removeAll", () => {
  it("removes managed skills and their links and keeps everything else", async () => {
    const other = path.join(root, ".claude-other", "skills");
    const names = await installSkills(home, [skill("northconn-a"), skill("northconn-b")]);
    await linkSkills(claude, home, names);
    await linkSkills(other, home, names);
    await userSkill(path.join(home, "paseo"));
    await userSkill(path.join(claude, "merge-train"));
    await userLink(path.join(claude, "paseo"), path.join(home, "paseo"));

    const events: SyncEvent[] = [];
    await removeAll(home, [claude, other], events);
    assert.deepEqual(await list(home), ["paseo"]);
    assert.deepEqual(await list(claude), ["merge-train", "paseo"]);
    assert.deepEqual(await list(other), []);
    assert.equal(events.filter((e) => e.action === "removed").length, 2);
    assert.equal(events.filter((e) => e.action === "unlinked").length, 4);
  });

  it("cleans dangling northconn links left when the managed folder is already gone", async () => {
    const names = await installSkills(home, [skill("northconn-a")]);
    await linkSkills(claude, home, names);
    await removeAll(home, []);
    await unlinkSkills(claude, home);
    assert.deepEqual(await list(claude), []);
  });

  it("does nothing, and creates nothing, when nothing was installed", async () => {
    await removeAll(home, [claude]);
    await assert.rejects(lstat(home));
    await assert.rejects(lstat(claude));
  });
});
