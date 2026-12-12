import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CanonicalSkill } from "../server/skill-types.ts";

export async function sandbox(): Promise<{ root: string; cleanup: () => Promise<void> }> {
  const root = await mkdtemp(path.join(tmpdir(), "northconn-test-"));
  return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

export function skill(name: string, body = `${name} body`, extra: Record<string, string> = {}): CanonicalSkill {
  return {
    name,
    files: { "SKILL.md": `---\nname: ${name}\ndescription: "test"\n---\n\n${body}\n`, ...extra },
  };
}

/** A user's own skill folder, not managed by the plugin. */
export async function userSkill(dir: string, text = "user skill"): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "SKILL.md"), text);
}

export async function userLink(link: string, target: string): Promise<void> {
  await mkdir(path.dirname(link), { recursive: true });
  await symlink(target, link, "dir");
}

export const read = (p: string) => readFile(p, "utf8");
export const list = async (dir: string) => (await readdir(dir)).sort();

export function overlayText(name: string, body = `${name} instructions`, extra = ""): string {
  return `---\nname: ${name}\nlabel: "${name.toUpperCase()} label"\ndescription: "About ${name}"\n${extra}---\n\n${body}\n`;
}

export async function writeOverlay(root: string, name: string, text = overlayText(name)): Promise<void> {
  await mkdir(path.join(root, name), { recursive: true });
  await writeFile(path.join(root, name, "OVERLAY.md"), text);
}
