import assert from "node:assert/strict";
import { mkdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { MAX_OVERLAY_BYTES } from "../shared/contracts.ts";
import { listOverlays, loadOverlay, OverlayError } from "../server/overlays.ts";
import { list, overlayText, sandbox, writeOverlay } from "./helpers.ts";

let root: string;
let base: string;
let cleanup: () => Promise<void>;

beforeEach(async () => {
  ({ root: base, cleanup } = await sandbox());
  root = path.join(base, "overlays");
  await mkdir(root);
});
afterEach(() => cleanup());

const addOverlay = (name: string, text = overlayText(name), dir = root) => writeOverlay(dir, name, text);

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return "ok";
  } catch (error) {
    assert.ok(error instanceof OverlayError, String(error));
    return error.code;
  }
};

describe("listOverlays", () => {
  it("treats a missing root as an empty, valid registry", async () => {
    const listing = await listOverlays(path.join(base, "nowhere"));
    assert.deepEqual({ ...listing, root: "" }, { root: "", rootExists: false, overlays: [], issues: [] });
  });

  it("treats an empty root as an empty registry", async () => {
    const listing = await listOverlays(root);
    assert.equal(listing.rootExists, true);
    assert.deepEqual(listing.overlays, []);
  });

  it("lists valid overlays sorted by id, with metadata but no instructions", async () => {
    await addOverlay("zeta");
    await addOverlay("alpha", overlayText("alpha", "x", 'version: "1.2.0"\n'));
    const listing = await listOverlays(root);
    assert.deepEqual(listing.overlays.map((o) => o.name), ["alpha", "zeta"]);
    assert.deepEqual(listing.overlays[0], {
      name: "alpha",
      label: "ALPHA label",
      description: "About alpha",
      version: "1.2.0",
      warnings: [],
    });
    assert.ok(!("instructions" in listing.overlays[0]));
  });

  it("reports invalid overlays without hiding the valid ones", async () => {
    await addOverlay("good");
    await addOverlay("no-file-here", "x");
    await rm(path.join(root, "no-file-here", "OVERLAY.md"));
    await addOverlay("mismatch", overlayText("other"));
    await addOverlay("broken", "---\nname: broken\n");
    await addOverlay("missing-label", "---\nname: missing-label\ndescription: d\n---\nbody\n");
    await addOverlay("empty-body", overlayText("empty-body", ""));
    await mkdir(path.join(root, "Bad_Name"));
    const listing = await listOverlays(root);
    assert.deepEqual(listing.overlays.map((o) => o.name), ["good"]);
    assert.deepEqual(
      Object.fromEntries(listing.issues.map((i) => [i.entry, i.code])),
      {
        "Bad_Name": "invalid-id",
        broken: "invalid-frontmatter",
        "empty-body": "empty",
        mismatch: "name-mismatch",
        "missing-label": "invalid-metadata",
        "no-file-here": "not-found",
      },
    );
  });

  it("sees added, changed and removed overlays without any restart", async () => {
    assert.deepEqual((await listOverlays(root)).overlays, []);
    await addOverlay("late");
    assert.deepEqual((await listOverlays(root)).overlays.map((o) => o.label), ["LATE label"]);
    await writeFile(path.join(root, "late", "OVERLAY.md"), overlayText("late").replace("LATE label", "Changed"));
    assert.deepEqual((await listOverlays(root)).overlays.map((o) => o.label), ["Changed"]);
    await rm(path.join(root, "late"), { recursive: true });
    assert.deepEqual((await listOverlays(root)).overlays, []);
  });

  it("warns about unknown frontmatter fields without acting on them", async () => {
    await addOverlay("x", overlayText("x", "body", "permissions: all\nrun: rm -rf /\n"));
    const [overlay] = (await listOverlays(root)).overlays;
    assert.deepEqual(overlay.warnings, ["Ignored unknown frontmatter fields: permissions, run."]);
  });

  it("ignores dotfiles and plain files in the root", async () => {
    await writeFile(path.join(root, "README.md"), "notes");
    await mkdir(path.join(root, ".git"));
    await addOverlay("a");
    const listing = await listOverlays(root);
    assert.deepEqual(listing.overlays.map((o) => o.name), ["a"]);
    assert.deepEqual(listing.issues, []);
  });

  it("does not recurse into nested folders", async () => {
    await addOverlay("nested", overlayText("nested"), path.join(root, "group"));
    const listing = await listOverlays(root);
    assert.deepEqual(listing.overlays, []);
    assert.deepEqual(listing.issues.map((i) => [i.entry, i.code]), [["group", "not-found"]]);
  });

  it("rejects a relative root", async () => {
    const listing = await listOverlays("relative/overlays");
    assert.deepEqual(listing.issues.map((i) => i.code), ["root-invalid"]);
  });
});

describe("loadOverlay", () => {
  it("returns the body without frontmatter", async () => {
    await addOverlay("host", overlayText("host", "# Context\n\nUse the shared cache."));
    const overlay = await loadOverlay(root, "host");
    assert.equal(overlay.instructions, "# Context\n\nUse the shared cache.");
    assert.ok(!overlay.instructions.includes("description"));
  });

  it("rejects path traversal and arbitrary paths as ids", async () => {
    await addOverlay("ok");
    for (const id of ["..", "../ok", "ok/../ok", "/etc", "a/b", ".hidden", "UPPER", "", "x".repeat(65)]) {
      assert.equal(await codeOf(loadOverlay(root, id)), "invalid-id", id);
    }
  });

  it("reports a missing overlay and a missing root", async () => {
    assert.equal(await codeOf(loadOverlay(root, "gone")), "not-found");
    assert.equal(await codeOf(loadOverlay(path.join(base, "nowhere"), "gone")), "not-found");
  });

  it("enforces the size limit", async () => {
    await addOverlay("big", overlayText("big", "x".repeat(MAX_OVERLAY_BYTES)));
    assert.equal(await codeOf(loadOverlay(root, "big")), "too-large");
    await addOverlay("fits", overlayText("fits", "x".repeat(MAX_OVERLAY_BYTES - 200)));
    assert.equal(await codeOf(loadOverlay(root, "fits")), "ok");
  });

  it("rejects invalid UTF-8", async () => {
    await mkdir(path.join(root, "bin"));
    await writeFile(path.join(root, "bin", "OVERLAY.md"), Buffer.concat([Buffer.from(overlayText("bin")), Buffer.from([0xff, 0xfe])]));
    assert.equal(await codeOf(loadOverlay(root, "bin")), "invalid-encoding");
  });

  it("rejects an OVERLAY.md that is a folder", async () => {
    await mkdir(path.join(root, "dir", "OVERLAY.md"), { recursive: true });
    assert.equal(await codeOf(loadOverlay(root, "dir")), "not-a-file");
  });

  describe("symbolic links", () => {
    it("allows an overlay folder linked from inside the root", async () => {
      await addOverlay("real");
      await mkdir(path.join(root, ".store"));
      await addOverlay("stored", overlayText("linked"), path.join(root, ".store"));
      await symlink(path.join(root, ".store", "stored"), path.join(root, "linked"), "dir");
      assert.equal((await loadOverlay(root, "linked")).name, "linked");
    });

    it("rejects an overlay folder that resolves outside the root", async () => {
      await addOverlay("outside", overlayText("outside"), path.join(base, "elsewhere"));
      await symlink(path.join(base, "elsewhere", "outside"), path.join(root, "outside"), "dir");
      assert.equal(await codeOf(loadOverlay(root, "outside")), "outside-root");
      assert.deepEqual((await listOverlays(root)).issues.map((i) => i.code), ["outside-root"]);
    });

    it("rejects an OVERLAY.md linked to a file outside the root", async () => {
      await mkdir(path.join(root, "sneaky"));
      await writeFile(path.join(base, "secret.md"), overlayText("sneaky"));
      await symlink(path.join(base, "secret.md"), path.join(root, "sneaky", "OVERLAY.md"));
      assert.equal(await codeOf(loadOverlay(root, "sneaky")), "outside-root");
    });

    it("follows a root that is itself a symlink", async () => {
      await addOverlay("a");
      await symlink(root, path.join(base, "root-link"), "dir");
      assert.equal((await loadOverlay(path.join(base, "root-link"), "a")).name, "a");
    });

    it("reports a dangling link as not found", async () => {
      await symlink(path.join(root, "missing-target"), path.join(root, "dangling"), "dir");
      assert.equal(await codeOf(loadOverlay(root, "dangling")), "not-found");
    });
  });

  it("never modifies the overlay files", async () => {
    await addOverlay("a");
    const before = await stat(path.join(root, "a", "OVERLAY.md"));
    await loadOverlay(root, "a");
    await listOverlays(root);
    const after = await stat(path.join(root, "a", "OVERLAY.md"));
    assert.equal(after.mtimeMs, before.mtimeMs);
    assert.deepEqual(await list(path.join(root, "a")), ["OVERLAY.md"]);
  });
});
