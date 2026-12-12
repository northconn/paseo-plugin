// A deliberately small YAML frontmatter reader for ROLE.md, SKILL.md and OVERLAY.md.
//
// Accepted: a document starting with a `---` line, then flat `key: value` lines up to a closing
// `---` line. A value is a plain scalar, a "double-quoted" string (JSON escapes) or a
// 'single-quoted' string ('' escapes a quote). Blank lines and `#` comment lines are ignored.
// Everything else (nesting, lists, anchors, tags, block scalars, duplicate keys) is rejected,
// and nothing is ever evaluated.

export class FrontmatterError extends Error {}

export interface Frontmatter {
  fields: Record<string, string>;
  body: string;
}

const KEY = /^([A-Za-z][A-Za-z0-9_-]*):(?:\s+(.*))?$/;
const PLAIN_FORBIDDEN_START = /^[[\]{}&*!|>%@`"']/;

function parseValue(raw: string, line: number): string {
  const value = raw.trim();
  if (value === "") return "";
  if (value.startsWith('"')) {
    if (!value.endsWith('"') || value.length < 2) throw new FrontmatterError(`line ${line}: unterminated "string"`);
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === "string") return parsed;
    } catch {
      // fall through to the error below
    }
    throw new FrontmatterError(`line ${line}: invalid "string"`);
  }
  if (value.startsWith("'")) {
    if (!value.endsWith("'") || value.length < 2) throw new FrontmatterError(`line ${line}: unterminated 'string'`);
    const inner = value.slice(1, -1);
    if (inner.replace(/''/g, "").includes("'")) throw new FrontmatterError(`line ${line}: invalid 'string'`);
    return inner.replace(/''/g, "'");
  }
  if (PLAIN_FORBIDDEN_START.test(value)) {
    throw new FrontmatterError(`line ${line}: only plain or quoted string values are supported`);
  }
  const comment = value.search(/\s#/);
  const plain = (comment >= 0 ? value.slice(0, comment) : value).trim();
  if (/:\s/.test(plain) || plain.endsWith(":")) {
    throw new FrontmatterError(`line ${line}: quote values that contain ": "`);
  }
  return plain;
}

/** Splits `text` into flat string fields and the Markdown body after the frontmatter. */
export function parseFrontmatter(text: string): Frontmatter {
  const source = text.startsWith("﻿") ? text.slice(1) : text;
  const lines = source.split(/\r?\n/);
  if (lines[0] !== "---") throw new FrontmatterError("missing frontmatter: the file must start with a --- line");
  const fields: Record<string, string> = {};
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === "---") {
      end = i;
      break;
    }
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (/^\s/.test(line)) throw new FrontmatterError(`line ${i + 1}: nested values are not supported`);
    const match = KEY.exec(line);
    if (!match) throw new FrontmatterError(`line ${i + 1}: expected "key: value"`);
    const key = match[1];
    if (Object.hasOwn(fields, key)) throw new FrontmatterError(`line ${i + 1}: duplicate key "${key}"`);
    fields[key] = parseValue(match[2] ?? "", i + 1);
  }
  if (end < 0) throw new FrontmatterError("unterminated frontmatter: no closing --- line");
  return { fields, body: lines.slice(end + 1).join("\n").trim() };
}
