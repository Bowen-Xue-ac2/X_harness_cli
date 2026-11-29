# `@deepseek-ai/dsh-headless`

English | [中文](README.zh.md)

The dsh one-shot bundle. [`cordis.patch.yml`](cordis.patch.yml) rides directly over [`dsh-base`](../base/README.md): it supplies the coding persona and tool mode, disables HMR, mounts Code Mode's worker as a core execution capability, and inserts this package's `headless-runner` plugin (config `{task}`, resolved from the injected `headlessStartup` provider). It mounts no Host, HTTP server, Web runtime, or browser plugin.

After the Loader settles, the runner reads the shared [`ctx.agentDefaultModel`](../../core/agent-default-model/README.md), creates one fresh persisted Agent through `ctx.agents`, submits the task as an ordinary user message, and waits for quiescence. It flushes the Session before folding the owned durable event interval, writes the last non-empty assistant text to stdout, and requests exit through the launcher-provided `ctx.appExit` host hook ([`dsh-cmdline`](../../boot/cmdline/README.md)) (final `turn/end` completed → 0, otherwise 1). A terminal `error` reason also writes its code and message to stderr; successful runs keep stderr empty. The process opens no listening port. The task text is this app's command line: the ordinary `headless-startup` provider ([`src/startup.ts`](src/startup.ts)) injects `ctx.cmdlineArgs` ([`dsh-cmdline`](../../boot/cmdline/README.md)), reads the positional argument of `dsh --profile headless "task"`, prints the app's `--help`, and provides `headlessStartup`; the runner injects that service and reads its task from lazy config. A missing or whitespace-only task is rejected before the runner activates.

Each invocation accepts one task. `dsh --profile headless --json "task"` writes a session record, turn status, committed text blocks, and a final record as JSON Lines. The final record contains `sessionId`, `reason`, and `text`. From the original directory, pass `--session-id <id>` to continue that saved headless session. Without `--json`, stdout contains the last non-empty assistant text.

Use `--evidence` for a verification summary. With `--json` the final record gains an `evidence` object. Its checks distinguish observed exit codes, unsuccessful calls, missing exit evidence and a task that ran no check. File changes cover successful edit/write tool calls. Pass `--session-id <id> /compact` to checkpoint a saved session before continuing it. The same project-scoped `/memory` commands work here and in terminal chat.

## Model Experience

### Project memory and verification guidance

#### What the model sees

The runner sends the human prompt, adds relevant confirmed notes within a 2 KiB budget, and supplies concise instructions on checking results.

#### Token effect

Verification guidance has a fixed cost. Recalled text from `project-memory` adds up to 2 KiB per request.

#### KV Cache effect

The workflow guidance is stable. Relevant saved facts vary with the project and request.

## Known Limitations and Deferred Work

- **One submitted task only** — the runner has no interactive follow-up surface; it waits through any work the Agent completes before returning to idle and prints the last non-empty assistant message in that interval.
- **`ctx.appExit` is launcher-owned** — booting the headless profile outside the `dsh` launcher fails loud at activation until the host provides the exit request.
