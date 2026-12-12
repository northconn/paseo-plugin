import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
// @ts-expect-error The generator is plain JavaScript without type declarations.
import { GENERATED_PATH, readSkills, render } from "../scripts/generate-skills.mjs";
import { CANONICAL_SKILLS } from "../server/generated/skills.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("canonical skills", () => {
  it("ships the three NorthConn roles", () => {
    assert.deepEqual(
      CANONICAL_SKILLS.map((s) => s.name),
      ["northconn-engineer", "northconn-orchestrator", "northconn-reviewer"],
    );
  });

  it("each SKILL.md has frontmatter whose name matches its folder and a description", () => {
    const skills = readSkills(root) as { name: string; files: Record<string, string> }[];
    for (const s of skills) {
      const text = s.files["SKILL.md"];
      assert.match(text, new RegExp(`^---\\nname: ${s.name}\\ndescription: ".+"\\n---\\n`));
    }
  });

  it("server/generated/skills.ts is up to date with skills/ (run `npm run generate`)", () => {
    assert.equal(readFileSync(path.join(root, GENERATED_PATH), "utf8"), render(root));
  });

  it("contains no machine-specific absolute paths or credentials", () => {
    for (const s of CANONICAL_SKILLS) {
      for (const text of Object.values(s.files)) {
        assert.doesNotMatch(text, /\/home\/|\/Users\/|[A-Z]:\\\\/);
        assert.doesNotMatch(text, /sk-[A-Za-z0-9]{10,}|ANTHROPIC_(API_KEY|AUTH_TOKEN)\s*=/);
      }
    }
  });
});
