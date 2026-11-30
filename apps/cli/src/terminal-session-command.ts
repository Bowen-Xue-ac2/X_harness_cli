/** Programmatic access to saved history and active shared sessions. @module @deepseek-ai/dsh/terminal-session-command */
import { randomUUID } from 'node:crypto'
import type { DshInvocation } from './args.ts'
import { connectTerminalHost, openTerminalHost, requireHostResult, type TerminalHost } from './terminal-host.ts'
import { loadTerminalSession } from './terminal-sessions.ts'
import { openTerminalHostCredentials, processExists, readTerminalHostState, terminalHostPaths, verifyTerminalSupervisor } from './terminal-host-state.ts'

async function writeRecord(value: unknown): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    process.stdout.write(JSON.stringify(value) + '\n', (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

/** @param invocation - Session, read mode or plain-text steering request from the launcher. */
export async function runTerminalSessionCommand(invocation: Extract<DshInvocation, { mode: 'session' }>): Promise<void> {
  const controller = new AbortController()
  const interrupt = (): void => { controller.abort() }
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  let host: TerminalHost | undefined
  try {
    const { signal } = controller
    const options = { cwd: process.cwd(), signal }
    const state = await readTerminalHostState(terminalHostPaths(process.env).state).catch((error: unknown) => {
      if (error instanceof Error && error.message === 'Invalid terminal Host state') return undefined
      throw error
    })
    if (state?.phase === 'ready' && processExists(state.supervisorPid) && processExists(state.pid)) {
      const { controlToken, launchUrl } = await openTerminalHostCredentials(state.credentials, signal)
      if (!await verifyTerminalSupervisor(state, controlToken, signal)) throw new Error('Shared Host identity could not be verified')
      host = await connectTerminalHost(options, new URL(launchUrl))
    } else if (invocation.action === 'history') {
      host = await openTerminalHost(options)
    } else {
      throw new Error('Live session commands require an active dsh --shared-host terminal.')
    }
    const { sessionId } = await loadTerminalSession(host, invocation.sessionId, signal)
    const address = { kind: 'session', sessionId } as const
    const { session } = host.remote
    if (invocation.action === 'history') {
      const history = requireHostResult(await session.events({ address, maxMessages: 100 }, signal))
      await writeRecord({ type: 'history', sessionId, ...history })
    } else if (invocation.action === 'events') {
      for await (const frame of session.follow({ address, activate: false, assistantStream: true }, signal)) {
        await writeRecord({ ...frame, sessionId })
      }
    } else {
      const { items } = requireHostResult(await session.list({}, signal))
      if (!items.some(item => item.sessionId === sessionId && item.running)) {
        throw new Error('There is no active turn to steer.')
      }
      requireHostResult(await session.prompt({
        sessionId, requestId: randomUUID(), mode: 'steer', content: [{ type: 'text', text: invocation.text }],
      }, signal))
      await writeRecord({ type: 'accepted', sessionId })
    }
  } catch (error) {
    if (!controller.signal.aborted) throw error
  } finally {
    process.removeListener('SIGINT', interrupt)
    process.removeListener('SIGTERM', interrupt)
    await host?.dispose()
    if (controller.signal.aborted) process.exitCode = 130
  }
}
