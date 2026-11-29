# `@deepseek-ai/dsh`

English | [中文](README.zh.md)

The `dsh` command is the product launcher for profiles: ordered stacks of plugin-bundle patch layers under the user's own overrides. [`src/args.ts`](src/args.ts) owns the command grammar, and [`src/bin.ts`](src/bin.ts) loads only the selected runner. Invalid commands, options from another mode, configuration errors, and boot failures exit nonzero.

## Project memory and verification

In chat, enter `/memory save procedure verification = pnpm test` to save the project’s agreed command. A later conversation in the same workspace can recall it. Use `/memory list`, `/memory show 1` and `/memory why run tests` to see scope, source and selection. Saving the same topic again supersedes its value. `/memory exclude 1` pauses recall and `/memory forget 1` removes its stored revisions. Previous conversations retain their original messages.

A successful, supported foreground check can create a project candidate. Review it with `/memory show <id>`, then `/memory accept <id>`, `/memory revise <id> <text>` or `/memory drop <id>`. User-wide preferences require an explicit `/memory save user preference …` command.

Use `/evidence` to see verified commands, their exit codes, file-tool edits and unresolved tool errors. Use `/activity find <call-id> <text>` to search the original recorded result. For automation, run `dsh --profile headless --json --evidence "run the tests"`. Set `DSH_MAX_MODEL_STEPS` to a positive integer to cap model steps per turn. A terminal supervisor inherits the value at startup.

## Entry modes

| Command | Purpose |
|---|---|
| `dsh` or `dsh cli` | Start an interactive terminal session. |
| `dsh --build-info` | Print the CLI version, build revision, and expected and installed Host versions without booting a profile. |
| `dsh --profile <name>` | Boot the named profile under `$DSH_HOME/profiles/<name>`. |
| `dsh --profile headless "job"` | Run one fresh persisted session, print the final answer, and exit. |
| `dsh web` | Alias of `--profile web`. |
| `dsh plugin --profile <name> <pnpm args>` | Manage a profile's plugins by forwarding to pnpm in the profile directory. |

The invoking directory is the default for workspace selection. The `web` and `headless` profiles auto-initialize from shipped templates. Manage custom profiles through `dsh plugin`.

Interactive sessions require a terminal. Use an explicit automation profile for piped input or output.

## App arguments

The launcher parses only its own flags and hands everything after them to the booted profile, where any injected app plugin may parse the shared immutable snapshot ([`dsh-cmdline`](../../packages/boot/cmdline/README.md)). Launcher flags therefore come first, and the first token the launcher does not recognize starts the app's arguments:

```sh
dsh --profile web --port 8080       # --port belongs to the web app
dsh --profile tui --resume <id>     # example, assuming the tui profile is installed; --resume belongs to the terminal app
dsh --profile headless "run the tests"
dsh --profile web --help            # the web app's flags, not the launcher's
dsh --help                          # the launcher's own help
```

## Profiles

A profile directory holds a `package.json` (out-of-tree plugin dependencies plus the profile manifest `dsh.profile` with its ordered `bundles` list) and a `cordis.patch.yml` (the user's own patch layer).

The tree composes over an empty root:
- each bundle's patch in `dsh.profile.bundles` order
- then the profile's `cordis.patch.yml`, then the home-level `$DSH_HOME/cordis.patch.yml`
- then `--patch` overlays

Bundles named in `dsh.profile.bundles` resolve from the dsh installation first (`@deepseek-ai/dsh-base`, `@deepseek-ai/dsh-web-app`, `@deepseek-ai/dsh-headless`), then from the profile's own `node_modules`, where pnpm installs out-of-tree plugins.

Use `--dump-default-config` and `--dump-config` to inspect the composed tree without booting it.

The [CLI behavior reference](reference/README.md) owns exact layer precedence, flags, shutdown behavior, deployment defaults, and source execution.

## Development

Production runs require built package and frontend artifacts. From the repository root, run `pnpm run build` separately, then use `pnpm dsh <args...>` to run the TypeScript entry and forward every argument; the [source-execution reference](reference/README.md#source-execution) owns the module-resolution contract.

The terminal Host adapter uses a dedicated installation of the official DSH prerelease. With Node 24.9 or newer, run `pnpm --dir apps/cli/runtime install --frozen-lockfile` from the repository root. For a checkout with a long Windows path, install the same runtime directory at a short path and set `DS_CLI_RUNTIME_DIR` to that installation. The Host stores its data under `ds-cli-host-0.2` inside the configured DSH home.
