import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
// @ts-expect-error The generator is plain JavaScript without type declarations.
import { GENERATED, readRoles, readSkills, render } from "../scripts/generate.mjs";
import { PLUGIN_VERSION, ROLES } from "../server/generated/roles.ts";
import { CANONICAL_SKILLS } from "../server/generated/skills.ts";
import { parseFrontmatter } from "../server/frontmatter.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("canonical roles", () => {
  it("ships orchestrator, engineer and reviewer with their labels", () => {
    assert.deepEqual(
      ROLES.map((r) => [r.name, r.label]),
      [
        ["engineer", "Implementation Engineer"],
        ["orchestrator", "Orchestrator"],
        ["reviewer", "Independent Reviewer"],
      ],
    );
  });

  it("each ROLE.md has name, label and description, and a body without frontmatter", () => {
    for (const role of readRoles(root) as { name: string; label: string; description: string; instructions: string }[]) {
      assert.ok(role.label && role.description, role.name);
      assert.ok(!role.instructions.startsWith("---"), role.name);
      assert.match(role.instructions, /^# Role\n/);
    }
  });

  it("names no provider, model or subscription", () => {
    for (const role of ROLES) {
      assert.doesNotMatch(role.instructions, /\b(claude|anthropic|deepseek|codex|openai|gpt|opus|sonnet|haiku)\b/i, role.name);
    }
  });

  it("embeds the package version", () => {
    assert.equal(PLUGIN_VERSION, JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version);
  });
});

describe("canonical skills", () => {
  it("keeps the three v0.1.0 skill names", () => {
    assert.deepEqual(
      CANONICAL_SKILLS.map((s) => s.name),
      ["northconn-engineer", "northconn-orchestrator", "northconn-reviewer"],
    );
  });

  it("each SKILL.md has frontmatter whose name matches its folder and a description", () => {
    for (const s of readSkills(root) as { name: string; files: Record<string, string> }[]) {
      const { fields } = parseFrontmatter(s.files["SKILL.md"]);
      assert.equal(fields.name, s.name);
      assert.ok(fields.description);
    }
  });

  it("each role skill carries a generated ROLE.md equal to its role, and SKILL.md points to it", () => {
    for (const skill of CANONICAL_SKILLS) {
      const role = ROLES.find((r) => `northconn-${r.name}` === skill.name);
      assert.ok(role, skill.name);
      const doc = skill.files["ROLE.md"];
      assert.ok(doc.includes(`# NorthConn Agent Role: ${role.label}\n\n${role.instructions}\n`), skill.name);
      assert.match(skill.files["SKILL.md"], /read `ROLE\.md` in this skill's folder/);
      assert.ok(skill.files["SKILL.md"].includes(`"NorthConn Agent Role: ${role.label}"`), skill.name);
    }
  });

  it("does not repeat the role's responsibilities in SKILL.md", () => {
    for (const skill of CANONICAL_SKILLS) {
      const role = ROLES.find((r) => `northconn-${r.name}` === skill.name)!;
      for (const line of role.instructions.split("\n").filter((l) => l.startsWith("- ") && l.length > 60)) {
        assert.ok(!skill.files["SKILL.md"].includes(line), `${skill.name} repeats: ${line}`);
      }
    }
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

describe("generated modules", () => {
  it("are up to date with roles/ and skills/ (run `npm run generate`)", () => {
    const out = render(root) as Record<string, string>;
    for (const [key, rel] of Object.entries(GENERATED as Record<string, string>)) {
      assert.equal(readFileSync(path.join(root, rel), "utf8"), out[key], rel);
    }
  });
});
