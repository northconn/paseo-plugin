# NorthConn Paseo plugin

A Paseo plugin that distributes NorthConn's shared engineering role skills to the coding
agents Paseo runs: Claude Code (every subscription or endpoint, including providers with their
own `CLAUDE_CONFIG_DIR`) and Codex. Each skill has one canonical definition in this repository.

| Skill | Role |
| --- | --- |
| `northconn-orchestrator` | Planning, architecture, requirements, task decomposition, delegation, verification, technical decisions |
| `northconn-engineer` | Implementation, tests, refactoring, documentation, correcting review findings |
| `northconn-reviewer` | Independent verification: correctness, architecture, regressions, security, acceptance criteria |

Agents discover the skills on their own (from each skill's `description`) and you can invoke
them by name, for example `/northconn-reviewer` in Claude Code, or by asking Codex to use the
skill by its name.

Requirements: Paseo daemon and app 0.21.1 or newer, plugins enabled on the daemon
(Settings > Plugins, or `"pluginsEnabled": true` in `~/.paseo/config.json`). Tested with Claude
Code 2.1.346 and Codex CLI 0.174.0 on Linux (WSL2).

## How it works

Paseo has no skill contribution for plugins, so the plugin places the skills where the agents
already look for user skills:

```
~/.agents/skills/northconn-<role>/           managed copy (Codex reads this folder)
  SKILL.md
  .northconn-managed-files.json              ownership marker: owner + sha256 of each file
<CLAUDE_CONFIG_DIR>/skills/northconn-<role>  symlink to the managed copy, one per Claude
                                             configuration directory (default ~/.claude)
~/.agents/skills/.northconn-link-dirs.json   folders the plugin linked into, for removal
```

- **When it runs.** On plugin start it installs the managed copies and links them into the
  daemon's default Claude configuration directory. Before each agent launch
  (`agent.open.before`) it reads the providers from the daemon configuration, finds every
  Claude provider (built-in `claude` and custom providers that extend it) and links the skills
  into that provider's `CLAUDE_CONFIG_DIR`. A provider added later is covered at its first
  launch. When nothing changed this is a hash check; it never blocks or fails a launch.
- **Ownership.** A folder is the plugin's only when it holds the marker with the plugin's
  owner; a link is the plugin's only when it points at one of those folders. An existing skill
  or link with the same name is reported as a conflict in the plugin logs and left unchanged.
  Nothing else in the skill folders is read, moved or deleted.
- **Upgrades.** Skills are rewritten in place (staged, then renamed), so an upgrade never
  produces a second copy. A skill removed from this repository is removed from disk.
- **Removal.** When the plugin stops (disable, reload, update, remove, daemon shutdown) it
  removes its links, its managed folders, its state file, and any `skills` folder it created
  that is empty again. The next start installs everything again.
- **What it never touches.** Provider configuration (`~/.paseo/config.json` providers, Claude
  `settings.json`, Codex `config.toml`), credentials, permissions and approval settings. It
  reads only the `extends`, `enabled` and `CLAUDE_CONFIG_DIR` fields of each provider and
  never logs configuration values. It does not create a Claude configuration directory that
  does not exist.

### Why the skills are embedded in the server bundle

Paseo compiles `index.server.ts` into one bundle and runs it from the daemon, with no path back
to the plugin folder and no support for importing Markdown. `npm run generate` therefore embeds
`skills/**` into `server/generated/skills.ts`. `skills/` stays the only place to edit a skill;
`npm test` fails when the generated module is out of date.

## Install

Typecheck and test first when installing from a working copy (`npm ci && npm run check`).

From a local folder (development; Paseo runs the plugin from that folder):

```bash
paseo plugin install /absolute/path/to/paseo-plugin
```

From the private NorthConn repository. The daemon fetches over SSH with the Git credentials of
the user it runs as, so that user needs read access to `northconn/paseo-plugin`:

```bash
paseo plugin install git@github.com:northconn/paseo-plugin.git
paseo plugin install git@github.com:northconn/paseo-plugin.git --ref v0.1.0   # a tag, branch or commit
```

The plugin has no runtime dependencies and no `build` step. Check it with:

```bash
paseo plugin ls northconn        # STATUS should be running
paseo plugin logs northconn      # installed / linked / conflict lines
ls -la ~/.agents/skills ~/.claude/skills | grep northconn
```

## Configuration

None. Claude configuration directories come from the Paseo provider settings you already
have; for example a custom provider

```json
"claude-r": { "extends": "claude", "env": { "CLAUDE_CONFIG_DIR": "/home/me/.claude-team" } }
```

gets the skills linked into `/home/me/.claude-team/skills` the first time a `claude-r` agent
opens. Every Claude subscription and Codex use the same managed copy.

## Upgrade

- Git installation: `paseo plugin update northconn` (add `--ref <tag>` to move to a specific
  release). Paseo stages the new revision, stops the old one (which removes the skills) and
  starts the new one (which installs them again). If preparation fails, the old version keeps
  running.
- Local folder: update the folder (`git pull`), then `paseo plugin reload northconn`.

Running agents pick up the new skills: Paseo reopens agents before their next prompt when a
plugin with an `agent.open.before` hook reloads.

## Remove

```bash
paseo plugin remove northconn
```

The plugin's stop handler removes every managed skill, link and state file. Paseo then deletes
the managed checkout of a Git installation; a local folder installation is never deleted. Your
own skills, other plugins' skills and provider configuration stay as they were.

If the plugin was ever killed without running its stop handler, remove the leftovers by hand.
Only entries carrying the plugin's marker, or links to them, are affected:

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

## Limitations

- The skills are user-wide on the daemon machine: Claude Code and Codex sessions started
  outside Paseo by the same user see them too, while the plugin is running.
- Install the plugin in one Paseo daemon per user account. Two daemons sharing a home directory
  would share `~/.agents/skills`, and stopping either would remove the skills for both.
- Claude providers with their own `CLAUDE_CONFIG_DIR` get the skills at their first launch
  after the plugin starts, not before.
- Codex is supported through `~/.agents/skills`; a custom `CODEX_HOME` does not change that.
  Codex providers that launch with a different `HOME` are not covered.
- On Windows the links are directory junctions. This milestone was verified on Linux only.
- Agent profiles, role selection when creating an agent and delegation policies are out of
  scope for 0.1.0.

## Develop

```bash
npm ci
npm run generate     # after editing anything under skills/
npm run check        # typecheck + tests (node:test, no extra dependencies)
paseo plugin reload northconn
```

To add a skill, create `skills/northconn-<name>/SKILL.md` with `name` and `description`
frontmatter (quote the description), run `npm run generate`, and commit both.

```
index.server.ts            plugin entry: start sync, agent.open.before hook, stop cleanup
server/manager.ts          serialized sync and removal, state file
server/sync.ts             install, update, link, unlink and remove with ownership rules
server/targets.ts          ~/.agents/skills and the Claude configuration directories
server/generated/skills.ts generated from skills/ (do not edit)
scripts/generate-skills.mjs the generator
skills/                    canonical skills
test/                      unit tests
```
