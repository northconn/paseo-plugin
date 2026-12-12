/** One canonical skill: its folder name and its files, keyed by POSIX path relative to the folder. */
export interface CanonicalSkill {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
}
