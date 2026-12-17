# NorthConn Paseo plugin

Composable agent configuration for Paseo. An agent is put together from independent parts:

**Agent = Runtime + Role + Overlays + Skills + Task**

| Part | What it is | Who owns it | How it reaches the agent |
| --- | --- | --- | --- |
| Runtime | Provider, subscription, model, thinking level, permission mode, Agent Profile, workspace | Paseo | Paseo, unchanged by this plugin |
| Role | Behavioural identity: responsibilities and working principles (Orchestrator, Implementation Engineer, Independent Reviewer) | This repository (`roles/`) | Injected into the system instructions |
| Overlay | Operational context: host, organisation, project governance, methods | The operator, on the daemon host (`~/.agents/overlays/`) | Injected into the system instructions, only when selected |
| Skill | Reusable procedure, loaded on demand | This repository (`skills/`) | The provider's native skill discovery |
| Task | The immediate objective | The operator or another agent | The normal Paseo conversation |

Roles and overlays are selected per agent in the native Paseo composer, independently of
provider, model and profile, and stored on the agent. The same role works with every supported
provider (see [Supported providers](#supported-providers)); the plugin contains no
provider-specific role text.

Requirements: Paseo daemon and app 0.21.1 or newer, plugins enabled on the daemon (Settings >
Plugins, or `"pluginsEnabled": true` in `~/.paseo/config.json`). Codex CLI 0.121.0 or newer.
Verified with Paseo 0.21.1, Claude Code 2.1.346, Codex CLI 0.174.0 and DeepSeek Harness (DSH
0.2.2-rc.5 through the DeepSeek Harness provider plugin with system prompt support) on Linux
(WSL2); see [docs/verification-0.2.0.md](docs/verification-0.2.0.md) and
[docs/verification-0.3.0.md](docs/verification-0.3.0.md).

## Roles

| Id | Label | In short |
| --- | --- | --- |
| `orchestrator` | Orchestrator | Requirements, architecture, planning, decomposition, delegation, verification, technical decisions |
| `engineer` | Implementation Engineer | Implementation, tests, refactoring, documentation, review findings, reproducible evidence |
| `reviewer` | Independent Reviewer | Independent verification of correctness, requirements, architecture, regressions, security and evidence |

Each role is `roles/<id>/ROLE.md`: YAML frontmatter (`name`, `label`, `description`) and a
Markdown body, which is the instructions. Custom local roles are not supported in 0.2.0.

## Skills

The v0.1.0 skills stay available under the same names: `northconn-orchestrator`,
`northconn-engineer`, `northconn-reviewer`. Since 0.2.0 a skill holds only procedures (brief
template, lifecycle, proof and report format, review checklist, verdict format). The role itself
lives in `roles/`; the generator copies it into each installed skill folder as `ROLE.md`, and
`SKILL.md` tells the agent to read it only when the role is not already in its system
instructions. An agent that invokes a skill without a selected role still gets the role.

Skill distribution is unchanged from v0.1.0:

```
~/.agents/skills/northconn-<role>/           managed copy (Codex reads this folder)
  SKILL.md, ROLE.md
  .northconn-managed-files.json              ownership marker: owner + sha256 of each file
<CLAUDE_CONFIG_DIR>/skills/northconn-<role>  symlink to the managed copy, one per Claude
                                             configuration directory (default ~/.claude)
~/.agents/skills/.northconn-link-dirs.json   folders the plugin linked into, for removal
```

The plugin installs and links the skills at start and before each agent launch, finds Claude
configuration directories from the daemon's provider settings (reading only `extends`, `enabled`
and `CLAUDE_CONFIG_DIR`), never overwrites a skill or link it does not own (clashes are logged),
and removes everything it added when it stops.

## Overlays

### Create an overlay

An overlay is a folder under the overlay root, named after its id, containing `OVERLAY.md`.
A synthetic example:

```bash
mkdir -p ~/.agents/overlays/example-host
cat > ~/.agents/overlays/example-host/OVERLAY.md <<'EOF'
---
name: example-host
label: Example host
description: "Tools and conventions of the example build host."
version: "1.0.0"
---

# Operational context

This host builds with `make` and keeps caches under `/var/cache/build`.

## Approval boundaries

Ask the operator before deleting caches or restarting services.

## References

Use the `northconn-engineer` skill for the proof and report format.
EOF
```

Then open the Overlays control in the composer and press Refresh. No plugin reload is needed to
add, change or remove an overlay.

### Format

- Folder name = id: lower-case letters, digits and dashes, 1 to 64 characters, starting with a
  letter or digit (`^[a-z0-9][a-z0-9-]{0,63}$`).
- Frontmatter, required: `name` (equal to the folder name), `label` (up to 80 characters),
  `description` (up to 500). Optional: `version`.
- Frontmatter syntax: flat `key: value` lines; values plain, `"double quoted"` or
  `'single quoted'`. Quote any value containing `: `. Nesting, lists, anchors, tags and block
  values are rejected. Unknown fields are reported as warnings and otherwise ignored: no field
  grants permissions, changes runtime settings or runs code.
- Body: the instructions, Markdown, not empty. Only the body is injected, never the frontmatter.
- Size: at most 64 KiB per `OVERLAY.md`, UTF-8.

### Where overlays live and what the plugin does with them

- Default root: `~/.agents/overlays` on the daemon host. Change it in Settings > Plugins >
  NorthConn > Overlay folder (an absolute path or `~/path`; empty means the default). A missing
  or empty root is a valid state.
- Discovery reads only the direct subfolders of the root, fresh on every request, sorted by id.
  Invalid overlays are reported with a reason and do not hide the valid ones.
- Lookups take ids, never paths. Every folder and `OVERLAY.md` is resolved with `realpath` and
  must stay inside the real root; symlinks are allowed only when they resolve inside the root.
  Only regular files are read.
- The plugin only reads overlays. It never writes, moves, copies, publishes or deletes them;
  reload, update, disable and remove leave them untouched. Overlays are not part of this
  repository or the plugin bundle.
- The app never reads the daemon's filesystem: it asks the plugin over typed RPCs
  (`northconn.roles.list`, `northconn.overlays.list`, `northconn.composition.preview`), which
  return overlay metadata and, for an explicitly requested preview only, the composed text.

## Select a role and overlays

In the composer of a new agent (a draft in a workspace, or the New workspace screen):

- **NorthConn role**: a select with No role (default) and the three roles, with descriptions.
- **Overlays**: opens the NorthConn modal. Add overlays from the available list, order them with
  ↑ and ↓, remove them, refresh the list, and see invalid overlays with their reasons. Nothing is
  selected by default. Selected overlays that no longer exist are marked.
- **Effective instructions** (in the same modal, collapsed by default): the order, the
  composed text and its approximate length. It makes no model request.

The selection is independent of the provider, model and profile controls, and changing them does
not reset it. In a running agent's composer the NorthConn control shows the stored configuration
read-only; roles and overlays are chosen when the agent is created.

## Composition

The plugin appends one block to the agent's system instructions:

```markdown
# NorthConn Agent Role: Orchestrator

[role instructions]

# NorthConn Operational Overlay: Host

[overlay instructions]

# NorthConn Operational Overlay: Governance

[overlay instructions]
```

- Order: the role, then the overlays in the stored order. Each role and overlay appears once.
- It is appended through `appendSystemPrompt` in `agent.open.before`, after the Agent Profile's
  system prompt, Paseo's own appended instructions and earlier plugins' contributions, which all
  stay as they are. Nothing replaces the provider's system prompt.
- It is rebuilt from the canonical role and the current overlay files every time the agent opens
  (create, reopen, resume, refresh). Paseo does not save it on the agent.
- An agent without NorthConn configuration, or with no role and no overlays, gets nothing.
- Unselected overlays are never read for an agent.

Roles and overlays are behavioural guidance. Their order is not a security mechanism, and
neither grants permissions or bypasses Paseo approvals.

### Stored configuration

The selection is stored as agent metadata under the key `northconn`:

```json
{ "northconn": { "schemaVersion": 1, "role": "orchestrator", "overlays": ["host", "governance"] } }
```

Ids only, never overlay text. The value is validated wherever it is used (unknown fields, a
different schema version, repeated or malformed ids are rejected). It survives app and daemon
restarts. Programmatic creation can pass the same value in `paseo.agents.create({ metadata })`.
Children of an agent do not inherit it.

### When instructions are missing

A configured agent never starts without its instructions:

| Condition | Result |
| --- | --- |
| No role and no overlays | Normal agent |
| Overlay root missing | Empty overlay list |
| Invalid overlay that is not selected | Reported in the modal; others still listed |
| Selected overlay removed, malformed or over 64 KiB | Creation fails, or the next reopen and message fail, with an error naming the overlay |
| Selected role unavailable | Same, naming the role |
| Stored configuration invalid | Same, explaining why |
| Provider not verified to deliver plugin instructions (see [Supported providers](#supported-providers)) | Creation fails; an existing agent fails at its next reopen and message. The composer shows "not supported by this provider" before creation |
| Provider reports that it does not apply plugin instructions | Same, as a compatibility error |
| Overlay list or preview temporarily unavailable | Error in the modal with Retry |

The error appears where the action was started, for example "Failed to send message: Plugin
northconn agent.open.before failed: NorthConn: the selected overlays cannot be used: Overlay
"host": not found in the overlay root." Fix or restore the overlay and send again. Other agents
are not affected.

## Supported providers

Paseo reports every plugin provider as accepting plugin instructions, but a provider plugin can
drop them without any error (DeepSeek Harness 0.1.0-beta.23 does). NorthConn therefore accepts a
role or overlays only on providers known to deliver them, and refuses every other provider
explicitly instead of letting an agent run without its instructions:

- **Always supported:** the built-in `claude` and `codex` providers and every custom provider
  that extends them (for example providers with their own `CLAUDE_CONFIG_DIR`), read from the
  `extends` chain in the daemon configuration.
- **Trusted by the operator:** providers listed under Settings > Plugins > NorthConn > Trusted
  providers (comma separated ids), and custom providers that extend them. Plugins cannot see
  which version of another provider plugin is installed, so list a provider only after
  confirming that its installed version passes Paseo's instructions to the model.
- **Everything else** (for example `copilot`, `opencode`, `pi`): refused.

DeepSeek Harness (`deepseek-harness`): skills work with any version. Roles and overlays need a
DeepSeek Harness provider plugin that applies Paseo's system prompt (it adds them as DSH's
`personaSuffix`, after DSH's own guidance); add `deepseek-harness` to the trusted providers once
that version is installed. Releases up to 0.1.0-beta.23 drop the instructions, so do not trust
the provider with them.

## SoFa MCP server

The plugin attaches SoFa's MCP server (`sofa`, HTTP transport, OAuth run by the CLI) to
interactive agent launches on the `claude` and `codex` provider families. A history open, a
background helper, a provider that does not accept MCP servers and every other provider
(DeepSeek Harness included) get no `sofa` server.

The URL comes from the installation first:

- **`SOFA_MCP_URL` in the daemon's environment** (set by a SoFa host's chart and read by the
  plugin server with `process.env`) is authoritative when set and non-empty. It must be an
  `https://` URL with no username or password; the host allowlist does not apply, and its
  normalized form is attached. An invalid value (for example `http://`, userinfo or garbage)
  attaches **no** `sofa` server and logs `sofa-mcp.env.rejected` with the reason; it never falls
  back to the setting or the default. When the env is set, the `sofa-mcp` host-scope setting is
  ignored, logged once as `sofa-mcp.env.overrides-setting`.
- **Without `SOFA_MCP_URL`** (unset or empty), workstations keep the setting: Settings > Plugins
  > NorthConn > `sofa-mcp` URL, accepted only when it is an `https://` URL on
  `mcp.northconn.com` with no username or password; otherwise the default
  `https://mcp.northconn.com/mcp` is used and the rejection is logged. A setting value may be
  normalized before attachment; a person's own `sofa` entry in the request is never overridden.

Logs record only ids, reasons and the URL hostname, never the full URL with a query.

## Sessions, reopening and providers

| | Claude Code (default config, other `CLAUDE_CONFIG_DIR`, DeepSeek-compatible endpoint) | Codex | DeepSeek Harness (trusted, with system prompt support) |
| --- | --- | --- | --- |
| Where the block goes | End of the system prompt of every API request | Developer instructions of the thread | End of DSH's system message (`personaSuffix`) |
| Reopen / resume with unchanged definitions | Same block, once | Nothing added | Same block, once (each open starts a new DSH process) |
| Reopen / resume after a role or overlay changed | The next request carries only the new block | Paseo adds one developer message with the complete new set, marked as superseding the earlier one; the original instructions stay in the conversation history | The rebuilt system message carries only the new block |
| Context compaction | The system prompt is re-sent with every request, so it is unaffected | Not verified | Not verified |

A change to an overlay applies at the agent's next open, not to a turn that is already running.
Paseo reopens agents before their next prompt after a plugin reload or update, and
`paseo agent reload <id>` reopens one agent. For a clean Codex history after a large change,
start a new agent.

## Logs

The plugin writes one JSON object per line to its log (`paseo plugin logs northconn`, or
Settings > Plugins > Logs). Events: `roles.discovered`, `overlays.discovered`,
`configuration.validated`, `configuration.rejected`, `composition.succeeded`,
`composition.failed`, `provider.unsupported`, `skills.sync`, `settings.invalid`,
`sofa-mcp.env.overrides-setting`, `sofa-mcp.env.rejected`, `sofa-mcp.url.rejected`,
`sofa-mcp.settings.failed`, `sofa-mcp.family.failed`, `sofa-mcp.skipped`. A composition records
the agent id, plugin version, provider, reason, role, overlay ids, SHA-256 of the role, of each
overlay and of the composed block, and its length. Logs never contain instruction text,
environment values (the SoFa MCP URL hostname is the only exception), or credentials.

## Privacy

Overlays are stored locally, but an injected overlay is sent to the selected provider's model
backend with every request of that agent, which may be a third-party endpoint. Select overlays
deliberately, keep secrets out of them, and remember that the preview shows exactly what is
sent. Overlay text is never logged and never sent to agents that did not select it.

## Install

The plugin has no runtime dependencies and no build step.

```bash
# From the private NorthConn repository (the daemon user needs read access over SSH)
paseo plugin install git@github.com:northconn/paseo-plugin.git
paseo plugin install git@github.com:northconn/paseo-plugin.git --ref v0.2.0   # a tag, branch or commit

# From a working copy (development)
npm ci && npm run check
paseo plugin install /absolute/path/to/paseo-plugin

paseo plugin ls northconn        # STATUS running
paseo plugin logs northconn
```

## Upgrade

- Git installation: `paseo plugin update northconn` (add `--ref <tag>` for a specific release).
  Paseo stages the new revision, stops the old one (which removes the managed skills) and starts
  the new one (which installs them again). If preparation fails the old version keeps running.
- From 0.2.0: agents with a role or overlays on a provider other than Claude, Codex or a trusted
  one now fail at their next open with an explicit error. Under 0.2.0 they ran without their
  instructions. Move them to a supported provider or trust the provider (see
  [Supported providers](#supported-providers)).
- From 0.1.0: no action needed. Skills keep their names and gain `ROLE.md`; existing agents have
  no NorthConn configuration and behave as before. Overlays start empty until you create some.
- Local folder: `git pull`, then `paseo plugin reload northconn`.

Open agents reopen before their next prompt after an upgrade.

### Roll back

`paseo plugin update northconn --ref <previous tag>`. Overlay files are not affected.

- To 0.2.0: the provider check goes away, so agents on providers that drop plugin instructions
  run without them again. The trusted providers setting is ignored.
- To 0.1.0: agents created with a role or overlays keep the `northconn` metadata, which 0.1.0
  ignores, so they run without those instructions until you upgrade again.

## Remove

```bash
paseo plugin remove northconn
```

The plugin removes its managed skills, links and state file; Paseo deletes the managed checkout
and the plugin settings (the overlay root and trusted providers settings). Overlays, your own skills and provider
configuration stay as they were. The `northconn` metadata stays on agents created with it and is
ignored without the plugin.

If the plugin was ever killed without running its stop handler, remove the skill leftovers by
hand. Only entries carrying the plugin's marker, or links to them, are affected:

```bash
cat ~/.agents/skills/.northconn-link-dirs.json      # the Claude skill folders that were linked
for d in ~/.claude/skills ~/.claude-*/skills; do     # adjust to the folders listed above
  find "$d" -maxdepth 1 -type l -lname "$HOME/.agents/skills/northconn-*" -print -delete
done
for m in ~/.agents/skills/northconn-*/.northconn-managed-files.json; do
  [ -f "$m" ] && rm -r -- "$(dirname "$m")"
done
rm -f ~/.agents/skills/.northconn-link-dirs.json
```

## Troubleshooting

| Symptom | Check |
| --- | --- |
| The NorthConn controls are missing from the composer | `paseo plugin ls northconn` shows `running`; the app and daemon are 0.21.1 or newer |
| An overlay is not listed | The modal's invalid list and `paseo plugin logs northconn` (`overlays.discovered`); folder name, `name`, required fields, quoting, size, symlinks outside the root |
| An agent fails with "NorthConn: ..." | The message names the role or overlay; restore it, or create a new agent without it |
| "is not verified to deliver NorthConn instructions" | The provider is neither Claude, Codex nor trusted: use another provider, remove the role and overlays, or trust it in the settings once its installed version delivers instructions |
| A change to an overlay is not visible | It applies at the next open: `paseo agent reload <id>`, or send the next message after a plugin reload |
| Which instructions did an agent get? | The `composition.succeeded` log line: hashes of the role, each overlay and the block |

## Known limitations

- Running agents show their NorthConn configuration read-only; it is chosen at creation.
- Codex keeps superseded instructions in its history (see above); compaction behaviour with
  injected instructions is not verified.
- Support is decided per provider id and family, not per provider plugin version: trusting a
  provider covers whatever version of its plugin is installed later.
- No provider reporting no `appendSystemPrompt` support was available to test; that path is
  covered by unit tests only and fails explicitly.
- Interaction with other plugins that also append instructions is covered by unit tests only.
- The plugin log keeps a limited number of recent lines; copy composition evidence you need to
  keep.
- The skills are visible to every Claude Code and Codex session of the daemon user while the
  plugin runs. Install the plugin in one Paseo daemon per user account.
- Verified on Linux only.

## Develop

```bash
npm ci
npm run generate     # after editing roles/ or skills/
npm run check        # typecheck + tests (node:test)
paseo plugin reload northconn
```

```
index.server.ts             daemon entry: hooks, RPCs, settings, skill sync
index.client.tsx            app entry: composer controls, settings screen
client/                     composer items, NorthConn modal, settings screen, RPC queries
shared/contracts.ts         metadata schema, RPC contracts, settings definition
shared/selection.ts         overlay selection ordering
server/agent-hooks.ts       create validation and open composition
server/composition.ts       deterministic composition and hashes
server/overlays.ts          read-only overlay registry
server/frontmatter.ts       strict frontmatter reader
server/roles.ts             role registry
server/manager.ts, sync.ts, targets.ts   v0.1.0 skill distribution
server/generated/           generated from roles/ and skills/ (do not edit)
scripts/generate.mjs        the generator
roles/, skills/             canonical roles and skills
test/                       unit tests
```
