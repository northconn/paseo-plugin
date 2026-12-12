# Verification report: 0.3.0

Status: complete for the daemon side. The composer warning and the Trusted providers settings
field have not been checked in the app yet (see "Not verified").

## Environment

| Component | Version |
|---|---|
| Paseo daemon and CLI | 0.21.1 |
| Claude Code | 2.1.346 |
| Codex CLI | 0.174.0 |
| DeepSeek Harness CLI (DSH) | 0.2.2-rc.5, `acp` profile |
| DeepSeek Harness provider plugin | 0.1.0-beta.23 (registry), and a local build of its `main` branch with system prompt support |
| Host | Linux (WSL2) |

## The defect

On 0.2.0 an agent on the `deepseek-harness` provider (plugin 0.1.0-beta.23), created with role
`engineer` and one overlay, was created and answered normally. NorthConn logged
`composition.succeeded`. DSH's own session log (`~/.dsh/sessions/...`) contained neither the role
nor the overlay marker.

Why: Paseo hands plugin providers the session's system prompt (`ProviderSessionConfig.systemPrompt`)
and reports `appendSystemPrompt` as supported. The provider ignored it. Paseo's ACP runner passes
it only to an ACP transformer, and this provider defines none.

## Provider check (NorthConn)

`npm run check`: typecheck and 119 tests pass. The client DOM audit finds nothing.

Daemon running the branch (`77a17fc`, then `d9d9375`). Each agent was created through the client
SDK. Evidence comes from the provider boundary, as in 0.2.0.

| # | Scenario | Result |
|---|---|---|
| G1 | `deepseek-harness`, role engineer, not trusted | Creation refused: `NorthConn: the provider "deepseek-harness" is not verified to deliver NorthConn instructions ...`; `provider.unsupported` logged (phase create) |
| G2 | Claude-R (extends `claude`), role engineer | Created; the request's system blocks carry `role:Implementation Engineer` |
| G3 | Codex, role engineer | Created; the thread's developer instructions carry `role:Implementation Engineer` |
| G4 | `deepseek-harness`, no NorthConn configuration | Created and answered normally |
| G4b | G4 given a role afterwards, then reloaded and sent a message | Reload and send fail with the same explicit error; `provider.unsupported` logged (phase open) |

## DeepSeek Harness system prompt support

This is a change to the DeepSeek Harness provider plugin (separate repository, local branch,
proposed upstream). It applies Paseo's system prompt as DSH's `personaSuffix`, through a private
per-process `--patch` built from the composed `system-prompt` row (`--dump-config`). A session that
cannot carry the prompt fails to open.

- Plugin checks: typecheck, lint and 317 tests pass (22 new).
- Direct check, before the change: DSH `acp` profile started with a hand-written persona suffix
  patch. The text sat at the end of DSH's system message in its session log, and the model quoted
  its marker.
- Through Paseo, local build installed beside the disabled registry version: an agent with a
  profile `systemPrompt` containing a marker and `${{ secrets.X }}`. The DSH session log's system
  message ends with that text, with the `{{` broken by a zero-width space. The session worked.
  The patch file was mode 600 in a 700 directory and was removed when the agent closed.

## NorthConn on DeepSeek Harness (trusted)

The settings had Trusted providers = `deepseek-harness`, with the local build running.

| Scenario | Result |
|---|---|
| Role engineer on `deepseek-harness` | Created; DSH's system message contains `# NorthConn Agent Role: Implementation Engineer`; `composition.succeeded` logged |
| The same agent reloaded and sent a message | The session's single system message carries exactly one role section (rebuilt, not duplicated) |

## Not verified

- App: the "not supported by this provider" label and modal message, and the Trusted providers
  field in Settings > Plugins > NorthConn.
- Overlays on DeepSeek Harness. Only a role was exercised; overlays travel in the same block.
- Context compaction on Codex and DeepSeek Harness.
- DSH versions other than 0.2.2-rc.5 in a real run. Older versions were checked by reading the
  published packages: `personaSuffix`, `--dump-config` and `--patch` exist from 0.1.5-rc.1.
