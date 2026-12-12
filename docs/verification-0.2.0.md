# Verification report: 0.2.0

Status: complete. Automated, runtime and app checks pass; open items are listed under "Not verified".

## Environment

| Component | Version |
|---|---|
| Paseo daemon and CLI | 0.21.1 |
| `@getpaseo/plugin` | 0.21.1 |
| Claude Code | 2.1.346 |
| Codex CLI | 0.174.0 |
| Host | Linux (WSL2) |

Runtimes exercised:

| Runtime | Kind |
|---|---|
| Claude-V | Claude Code, default configuration folder |
| Claude-R | Claude Code, alternative `CLAUDE_CONFIG_DIR` |
| Claude-W | Claude Code, alternative `CLAUDE_CONFIG_DIR`, DeepSeek-compatible endpoint |
| Codex | Codex CLI |

All overlays used were synthetic (`nc-test-*`) and were removed after the run.

## Method

The plugin was installed into the daemon first from the working copy, then from Git (the
`feat/composable-config-0.2.0` branch). Agents were created through the Paseo client SDK with
`northconn` metadata, then sent a short prompt.

Evidence was read at the provider boundary, never from the agent's own report:

- Claude Code: the `api-request-shape` records in the session transcript of the configuration
  folder in use, field `shape.system`.
- Codex: the session rollout file, developer `response_item` entries (thread developer
  instructions and `paseo_instruction_snapshot` messages).

Each check looked for the `# NorthConn Agent Role: <label>` and
`# NorthConn Operational Overlay: <label>` section headings, their order, their count, and a
unique marker in each synthetic overlay.

## Automated checks

`npm run check` (typecheck and `node:test`): 106 tests, 106 pass. The client DOM audit from the
Paseo plugin guide finds nothing in `client/`.

## Composition

| # | Scenario | Runtime | Result |
|---|---|---|---|
| S1 | No configuration | Claude-V | No NorthConn section added |
| S2 | Role only (orchestrator) | Claude-R | Orchestrator section present, once |
| S3 | Overlay only | Codex | Overlay present in developer instructions |
| S4 | Engineer + overlays [beta, alpha] | Claude-W | Sections in order: role, beta, alpha |
| S5 | Same role (reviewer) on two providers | Claude-V, Codex | Reviewer section on both |
| S6 | Different role, same provider | Claude-V | Orchestrator on one agent, reviewer on the other |
| S7 | Profile system prompt + reviewer + overlay | Claude-V | Profile text first, NorthConn sections after, both intact |
| S8 | Missing overlay at creation | Claude-V | Creation refused: overlay not found |
| S9 | Overlay created while the daemon runs | Codex | Used at once, no reload or restart |

## Lifecycle

| Scenario | Runtime | Result |
|---|---|---|
| Overlay edited, agent reloaded | Claude-V | Next request carries only the new text |
| Overlay edited, agent reloaded | Codex | One snapshot message with the new text; the earlier text stays in history, marked superseded |
| Repeated reloads (twice each) | Claude-R, Codex | One section per request; Codex adds no snapshot when the text is unchanged |
| Selected overlay removed | Claude-W | Reload and next message fail with "NorthConn: the selected overlays cannot be used: Overlay "nc-test-beta": not found in the overlay root."; logged as `composition.failed`; works again once restored |
| Daemon restart | Claude-R, Codex | Metadata kept; composed again with `reason: resume`; no duplicate section; no new Codex snapshot |

## Plugin lifecycle and upgrade

| Scenario | Result |
|---|---|
| Install from Git at `main` (0.1.0), then `paseo plugin update --ref feat/composable-config-0.2.0` | Plugin running at 0.2.0; skill folders gain `ROLE.md`; an existing configured agent composes as before |
| Skills after the upgrade | The three `northconn-*` skills are listed by all four runtimes |
| Plugin reload, disable, enable, remove, Git install, update | Overlay root unchanged: same paths, sizes, modification times and SHA-256 before and after |

## Logs

`paseo plugin logs northconn` shows `roles.discovered`, `overlays.discovered`,
`configuration.validated` / `configuration.rejected`, `composition.succeeded` /
`composition.failed` and `skills.sync` events. They carry ids, SHA-256 hashes and lengths; no
instruction text, environment values or credentials were found in them.

## App (UI) checks

Run by the operator in the Paseo app against the plugin installed from Git (`0ff0151`), then
checked at the provider boundary where noted.

| # | Check | Result |
|---|---|---|
| 1 | NorthConn role and Overlays controls in a new agent's composer | Present |
| 2 | Role list shows the three roles with descriptions | Pass |
| 3 | Overlay window lists Test Alpha, Beta, Gamma; `nc-test-invalid` shown as invalid with its reason ("line 3: quote values that contain ": "") | Pass |
| 4 | Add Beta, then Alpha; move Alpha up | Alpha first |
| 5 | Preview shows order, character count and text | Pass |
| 6 | Provider and model changed several times | Role and overlays kept |
| 7 | Overlay added while the window is open, then Refresh | New overlay listed |
| 8 | Agent created from the composer (Claude-R) | Metadata `{schemaVersion: 1, role: orchestrator, overlays: [nc-test-alpha, nc-test-beta]}`; provider request carries Orchestrator, Test Alpha, Test Beta in that order with current overlay content; `composition.succeeded` logged with hashes only |
| 9 | Running agent's composer | "NorthConn: Orchestrator + 2 overlays" summary opens the window read-only |
| 10 | Settings, Plugins, NorthConn | Overlay folder field present |
| 11 | Steps 1 to 5 in a dark theme | Readable |
| 12 | Agent Profile interaction | Not run: no Agent Profile on the host |

## Not verified

- Codex behaviour after context compaction.
- A provider that does not accept appended system instructions (no such provider was available;
  the path is unit-tested).
- Another plugin appending instructions in the same open (unit-tested only).
- Agent Profile selection in the composer together with a NorthConn selection (no profile on
  the host; S7 covers a profile system prompt created through the SDK).
- Phone layout of the composer controls.
