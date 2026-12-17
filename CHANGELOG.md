# Changelog

## 0.3.3: the SoFa MCP server takes the installation's URL

### Fixed

- On a host whose installation MCP URL is not production (`https://mcp.northconn.com/mcp`), the
  `sofa` server the plugin attached to every Claude and Codex launch pointed at production. The
  plugin now reads `SOFA_MCP_URL` from the daemon environment (set by the host chart) and uses
  it first: any `https://` host is accepted without the workstation allowlist, with no username
  or password, attached in its normalized form. An invalid env value attaches no `sofa` server
  and logs `sofa-mcp.env.rejected` with the reason; it never falls back to the setting or the
  default. When the env is set, the host-scope `sofa-mcp` setting is ignored (logged once as
  `sofa-mcp.env.overrides-setting`).
- Without `SOFA_MCP_URL` (unset or empty), workstation behavior is unchanged: the `sofa-mcp`
  setting with its `mcp.northconn.com` allowlist, else the default. Logs carry only ids, reasons
  and the URL hostname, never the full URL with a query.

### Upgrade

From 0.3.2: `paseo plugin update northconn` (or `--ref v0.3.3`). No configuration change is
needed. A host already setting `SOFA_MCP_URL` starts attaching the installation's URL at its
agents' next open; the first-start `sofa-mcp` setting stays as a fallback for workstations.

### Rollback

`paseo plugin update northconn --ref v0.3.2` restores the production-only attachment on
non-production hosts.

## 0.3.2: SoFa MCP server only for Claude and Codex providers

### Fixed

- A DeepSeek Harness agent could no longer open, start or receive messages: the app showed
  "Internal error" (`agent_refresh_failed`). 0.3.1 attached the `sofa` server to every provider
  that accepts MCP servers, but SoFa's server requires OAuth, which DeepSeek Harness cannot run,
  and DeepSeek Harness rejects the whole session when an MCP server fails to connect.
  The `sofa` server now goes only to providers of the `claude` and `codex` families (custom
  providers that extend them included). Every other provider keeps its MCP servers unchanged,
  a provider listed under "Trusted providers" included: that setting covers role and overlay
  delivery, not OAuth.
- When the provider's family cannot be read (the daemon configuration does not answer within
  10 seconds), the launch gets no `sofa` server and the plugin logs `sofa-mcp.family.failed`.

### Upgrade

From 0.3.1: `paseo plugin update northconn` (or `--ref v0.3.2`). A DeepSeek Harness agent that
failed under 0.3.1 opens again at its next open; nothing in it needs repair.

### Rollback

`paseo plugin update northconn --ref v0.3.1` brings back the failure above for DeepSeek Harness
agents. `--ref v0.3.0` removes the `sofa` server from every agent at its next open.

## 0.3.1: SoFa MCP server attachment

### Added

- SoFa's MCP server (`https://mcp.northconn.com/mcp`, a host-scope setting) is attached to every
  interactive agent launch whose provider accepts MCP servers, under the name `sofa`. The client
  runs SoFa's OAuth itself; no token or credential is injected.

### Changed

- The `sofa-mcp` URL setting is accepted only when it is an https URL on an allowlisted host
  (`mcp.northconn.com`); any other value is logged and the default is used.
- A history open and a background helper agent get no `sofa` server. A `sofa` server from another
  plugin fails the open (Paseo refuses the name collision). Which entry wins against a `sofa` in the
  CLI's own configuration depends on the provider.

### Upgrade

From 0.3.0: `paseo plugin update northconn` (or `--ref v0.3.1`). No configuration change is needed.

### Rollback

`paseo plugin update northconn --ref v0.3.0`. The `sofa-mcp` setting is ignored by 0.3.0. An agent
already running keeps its `sofa` server until its next open.

## 0.3.0: Provider verification and DeepSeek Harness

### Fixed

- An agent with a role or overlays could run without them, with no error. Paseo reports every
  plugin provider as accepting plugin instructions, and DeepSeek Harness 0.1.0-beta.23 drops them.
  NorthConn now accepts a configuration only on providers known to deliver it. Every other
  provider gets an explicit error, at creation or at the next open of an existing agent.

### Added

- Provider support: the built-in `claude` and `codex` providers and custom providers that extend
  them (read from the daemon configuration's `extends` chain) are always supported.
- Settings > Plugins > NorthConn > Trusted providers: provider ids the operator confirmed deliver
  plugin instructions, for example `deepseek-harness` with a DeepSeek Harness version that
  applies Paseo's system prompt. Custom providers that extend a trusted one are trusted too.
- The composer marks the Overlays control "not supported by this provider" and the NorthConn
  modal explains why before an unsupported agent is created.
- RPC `northconn.provider.support`.

### Upgrade

- From 0.2.0: agents with a role or overlays on an unsupported provider fail at their next open
  with an explicit error instead of running without their instructions. Move them to a
  supported provider, or trust the provider once its installed version delivers instructions.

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
