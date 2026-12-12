import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_OVERLAYS } from "../shared/contracts.ts";
import { addOverlay, moveOverlay, removeOverlay } from "../shared/selection.ts";

describe("overlay selection", () => {
  it("adds at the end, once, up to the limit", () => {
    assert.deepEqual(addOverlay(["a"], "b"), ["a", "b"]);
    assert.deepEqual(addOverlay(["a", "b"], "a"), ["a", "b"]);
    const full = Array.from({ length: MAX_OVERLAYS }, (_, i) => `o${i}`);
    assert.deepEqual(addOverlay(full, "extra"), full);
  });

  it("removes", () => {
    assert.deepEqual(removeOverlay(["a", "b", "c"], "b"), ["a", "c"]);
    assert.deepEqual(removeOverlay(["a"], "x"), ["a"]);
  });

  it("moves up and down and ignores moves past the ends", () => {
    assert.deepEqual(moveOverlay(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
    assert.deepEqual(moveOverlay(["a", "b", "c"], "a", 1), ["b", "a", "c"]);
    assert.deepEqual(moveOverlay(["a", "b"], "a", -1), ["a", "b"]);
    assert.deepEqual(moveOverlay(["a", "b"], "b", 1), ["a", "b"]);
    assert.deepEqual(moveOverlay(["a"], "x", 1), ["a"]);
  });
});
