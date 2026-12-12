// The built-in NorthConn roles, generated from roles/<id>/ROLE.md.

import { ROLES } from "./generated/roles.ts";

export interface RoleDefinition {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  /** The Markdown body of ROLE.md, without frontmatter. */
  readonly instructions: string;
}

export function listRoles(roles: readonly RoleDefinition[] = ROLES) {
  return roles.map(({ name, label, description }) => ({ name, label, description }));
}

export function findRole(name: string, roles: readonly RoleDefinition[] = ROLES): RoleDefinition | null {
  return roles.find((role) => role.name === name) ?? null;
}
