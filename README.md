# DS_CLI

![DS_CLI banner with a terminal and two paths reconnecting](assets/ds-cli-banner.png)

English · [简体中文](README.zh.md)

**harness in cli** DS_CLI builds on DeepSeek Harness `0.2.2-rc.5`. Start in a project, choose what the agent can do, and reopen saved conversations from PowerShell or Git Bash.

[Quick start](#quick-start) · [Everyday commands](#everyday-commands) · [Learn more](#learn-more)

## Quick start

Use Node.js 24.9+ and pnpm 11.7.0 to build DS_CLI from source.

```sh
git clone https://github.com/Bowen-Xue-ac2/DS_CLI.git
cd DS_CLI
pnpm install --frozen-lockfile
pnpm --dir apps/cli/runtime install --frozen-lockfile
pnpm run build:lib
node apps/cli/lib/bin.js --build-info
node apps/cli/lib/bin.js --choose
```

Set `DEEPSEEK_API_KEY` in the launch environment before starting the Host to use the default DeepSeek provider. In the chooser, use **Tab** to move between workspace, agent, and permissions, **↑ / ↓** to change a selection, and **Enter** to confirm. Start with `read-only` and ask the agent to explain a file.

The examples below use `dsh` for the installed entry point. From a source checkout, use `node apps/cli/lib/bin.js` in its place.

## Host lifecycle

`dsh` starts a Host owned by the terminal. Exiting stops active work and preserves the saved conversation. Run `dsh --resume` to reopen it. Each `DSH_HOME` allows one Host at a time.

Use `dsh --shared-host` when jobs should continue after terminal exit. Run `dsh host restart` to restart that Host and wait for it to become ready. Restart ends active work. Use `dsh host restart --yes` for scripts.

## Everyday commands

| I want to… | Use |
| --- | --- |
| Work in a specific folder | Run `dsh` from a registered project, or use `dsh --choose`. In chat, use `/workspace` to switch projects and `/cd` to change the tool working directory. |
| Continue after closing the terminal | Run `dsh --resume` in the same project to reopen saved chat and unsent text. Use `dsh --shared-host` when jobs should keep running after terminal exit. |
| Open a command or add context | Type `/` for commands, `@` for files, folders, sessions and plugins, or `$` for skills and MCP connectors. `/status` shows the DeepSeek account balance. Each menu opens as soon as you type the symbol. |
| Follow live progress | Press **Ctrl+T** while the agent runs. New activity moves earlier rows up. Scrolling back pauses the view, and **End** resumes following. Press **Ctrl+O** to expand tool output and **Esc** to return to chat. |
| Steer an active turn | Use `/steer <instruction>` to send an instruction for the agent’s next step. Use `/ps` to check running jobs and shells. |
| See what the agent did | Open `/activity` for tool calls and timing, `/agents` for delegated work, or `/diff` for the Host’s latest change summary. Set the session’s permissions with `/permission`. |
| Keep a shell running | In `dsh --shared-host`, open `/terminal new` and type `~.` to return to chat. Reconnect with `/terminal`. Restart the shared Host with `dsh host restart`. |
| Remember a project convention | Enter `/memory save procedure verification = pnpm test`. In a later chat, use `/memory why run tests` to see why the command was recalled. |
| Check what actually passed | Open `/evidence` for commands, exit codes and subsequent edits. Use `/activity find <call-id> <text>` to find the original tool output. |
| Automate a verified run | Run `dsh --profile headless --json --evidence "run the tests"` for a machine-readable report. Large MCP catalogs load tool definitions on demand in headless mode. |

Try typing `@`, selecting `README.md`, and asking **“Explain the startup steps and point out which commands write to disk.”** The input menu stays scoped to the active workspace and agent. Open `/help` in chat for more commands.

## Learn more

- [Interactive CLI guide](docs/user/guide/cli.md) ([中文](docs/user/guide/cli.zh.md)) covers setup, keyboard controls, and session management.
- [Capabilities and platform support](docs/user/guide/cli-capabilities.md) ([中文](docs/user/guide/cli-capabilities.zh.md)) covers MCP, plugins, scheduled jobs, worktrees, and browser handoff.
- [Development guide](docs/development.md) ([中文](docs/development.zh.md)) covers contributing and local checks.

Forked from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Licensed under [MIT](LICENSE).

— Bowen 😄🤝
