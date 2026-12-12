NorthConn shares its engineering role skills with every coding agent that Paseo runs on a host. It ships three skills: an orchestrator for planning, delegation and verification, an engineer for implementation from an explicit brief, and an independent reviewer that ends in an approve or block verdict. Claude Code and Codex agents discover them on their own, and you can also invoke them by name.

## How it works

Each skill has one canonical copy, kept in `~/.agents/skills`, where Codex reads it. Every Claude Code configuration directory in use gets a link to that copy. That covers the default `~/.claude` and the `CLAUDE_CONFIG_DIR` of each custom Claude provider, so every Claude subscription and endpoint sees the same skills. The plugin finds the Claude providers in the daemon's provider settings each time an agent opens. It reads only their `extends`, `enabled` and `CLAUDE_CONFIG_DIR` fields.

## Setup

Plugins must be enabled on the daemon. The plugin needs no settings, accounts or tokens. It requires Paseo 0.21.1 or newer and was verified on Linux with Claude Code and Codex.

## Data and limits

- The plugin writes only its own skill folders, which carry an ownership marker, the links to them, and one state file in `~/.agents/skills`.
- A skill or link that already exists under the same name is left unchanged and reported in the plugin logs.
- It does not change provider configuration, credentials or permissions, and it sends nothing over the network.
- Disabling or removing the plugin removes everything it added.
- The skills are available to every Claude Code and Codex session of the same user while the plugin runs, including sessions started outside Paseo.
