NorthConn lets you give any agent a role and operational context, independently of its provider, model and profile. You pick a role (Orchestrator, Implementation Engineer or Independent Reviewer) and any number of local overlays in the composer when you create the agent, and the plugin adds their instructions to the agent's system instructions. It also shares the NorthConn role skills with Claude Code and Codex.

## How it works

Roles ship with the plugin. Overlays are Markdown files you keep on the daemon host, one folder per overlay with an `OVERLAY.md`, by default in `~/.agents/overlays`. The selection is saved on the agent as ids. Each time the agent opens, the plugin rebuilds the instructions from the role and the current overlay files and appends them after the profile and Paseo instructions. If a selected overlay or role cannot be used, the agent does not start and the error names it.

The skills keep one canonical copy in `~/.agents/skills`, where Codex reads them, with a link from each Claude Code configuration directory in use.

## Setup

Plugins must be enabled on the daemon. Paseo 0.21.1 or newer and Codex 0.121.0 or newer are required. The overlay folder can be changed in the plugin settings. Verified on Linux with Claude Code, Codex and DeepSeek Harness.

Roles and overlays are accepted on Claude and Codex providers, including custom providers that extend them, and on providers you list as trusted in the plugin settings. Some provider plugins drop the instructions Paseo hands them, so every other provider is refused with an explicit error rather than running an agent without its role. List a provider as trusted only once its installed version delivers the instructions, for example a DeepSeek Harness version that applies Paseo's system prompt.

## Data and limits

- Overlays are only read, never changed, copied or removed, and are not part of the plugin.
- Selected overlay text is sent to the agent's provider with its requests; nothing is selected by default.
- Logs record ids, hashes and lengths, never instruction text or credentials.
- Each overlay is limited to 64 KiB and must stay inside the overlay folder.
- Roles and overlays are guidance; they grant no permissions.
- Roles and overlays are chosen at creation and shown read-only in running agents.
- The skills are available to every Claude Code and Codex session of the same user while the plugin runs.
