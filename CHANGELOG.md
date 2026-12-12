# Changelog

## 0.2.0: Composable agent configuration

### Added

- Built-in roles `orchestrator`, `engineer` and `reviewer` (`roles/<id>/ROLE.md`), injected into
  an agent's system instructions when selected.
- Local operational overlays: `<root>/<id>/OVERLAY.md` on the daemon host, default root
  `~/.agents/overlays`, configurable in the plugin settings. Read-only, discovered on every
  request, validated (strict frontmatter, id-only lookups, realpath confinement, 64 KiB limit).
- Composer controls: NorthConn role select and an Overlays modal with ordering, refresh, invalid
  overlay reporting and a preview of the effective instructions. Read-only summary in running
  agents.
- Agent metadata `northconn: { schemaVersion: 1, role, overlays }`, validated at creation and
  recomposed on every open; a configured agent fails explicitly instead of starting without its
  instructions; unsupported providers fail with a compatibility error.
- Typed RPCs `northconn.roles.list`, `northconn.overlays.list`, `northconn.composition.preview`.
- Structured JSON logs with SHA-256 evidence and no instruction content.

### Changed

- The three skills now contain procedures only; each installed skill folder receives a generated
  `ROLE.md` with its role, so role text has one source. Skill names, distribution, ownership,
  conflict protection and removal are unchanged.
- `scripts/generate-skills.mjs` became `scripts/generate.mjs` and also generates
  `server/generated/roles.ts`.
- The plugin now has a client entry (`index.client.tsx`).

### Upgrade

From 0.1.0: `paseo plugin update northconn` (or `--ref v0.2.0`). No configuration change is
needed; existing agents keep running without NorthConn instructions.

### Rollback

`paseo plugin update northconn --ref v0.1.0`. Agents created with a role or overlays keep their
`northconn` metadata, which 0.1.0 ignores. Overlay files are not affected.

## 0.1.0: Skill distribution

- Distributes `northconn-orchestrator`, `northconn-engineer` and `northconn-reviewer` to Claude
  Code (every `CLAUDE_CONFIG_DIR`) and Codex, with ownership markers, conflict protection and
  removal on stop.
