import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FrontmatterError, parseFrontmatter } from "../server/frontmatter.ts";

describe("parseFrontmatter", () => {
  it("reads plain, double-quoted and single-quoted values and the body", () => {
    const { fields, body } = parseFrontmatter(
      '---\nname: host\nlabel: "Host: WSL"\ndescription: \'It\'\'s local\'\nversion: "1.0.0"\n# comment\n\n---\n\n# Body\n\ntext\n',
    );
    assert.deepEqual(fields, { name: "host", label: "Host: WSL", description: "It's local", version: "1.0.0" });
    assert.equal(body, "# Body\n\ntext");
  });

  it("accepts CRLF line endings and a byte order mark", () => {
    const { fields, body } = parseFrontmatter("﻿---\r\nname: a\r\n---\r\nbody\r\n");
    assert.equal(fields.name, "a");
    assert.equal(body, "body");
  });

  it("strips trailing comments from plain values", () => {
    assert.equal(parseFrontmatter("---\nname: a # note\n---\nb").fields.name, "a");
  });

  for (const [label, text, pattern] of [
    ["no frontmatter", "# just markdown", /missing frontmatter/],
    ["unterminated", "---\nname: a\n", /unterminated/],
    ["nested value", "---\nname:\n  child: x\n---\n", /nested/],
    ["list", "---\ntags:\n- a\n---\n", /expected "key: value"/],
    ["flow mapping", "---\nname: {a: 1}\n---\n", /only plain or quoted/],
    ["anchor", "---\nname: &x a\n---\n", /only plain or quoted/],
    ["tag", "---\nname: !!js/function x\n---\n", /only plain or quoted/],
    ["block scalar", "---\nname: |\n---\n", /only plain or quoted/],
    ["duplicate key", "---\nname: a\nname: b\n---\n", /duplicate/],
    ["unquoted colon", "---\nlabel: a: b\n---\n", /quote values/],
    ["bad double quote", '---\nname: "a\n---\n', /unterminated/],
    ["bad single quote", "---\nname: 'a'b'\n---\n", /invalid 'string'/],
  ] as const) {
    it(`rejects ${label}`, () => {
      assert.throws(() => parseFrontmatter(text), (error: unknown) => error instanceof FrontmatterError && pattern.test(error.message));
    });
  }
});
