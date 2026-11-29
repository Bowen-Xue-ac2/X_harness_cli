/** Evidence from one turn's committed events, shared by interactive and headless chat. */
import { chatMemory } from './chat-memory.ts'

/** Working practices shared by both shipped chat entry points. */
export const workPractices = 'For a repair, reproduce the failing check before editing, then rerun that same check and its relevant neighbors. Run each verification as a separate foreground command so its exit status can be cited. When a call is denied, use the allowed form described in its result. If verification did not run, report the blocker. For symbol questions, use configured definitions and references or trace imports and read the caller to disambiguate names. For large logs, search for failure markers and read a short window around the match.'
/** Optional upper bound per turn. A stopped turn can be continued with a new user message.
 * @param value - Optional configured step limit.
 * @returns A guard when a limit is configured.
 */
export function modelStepBudget(value: string | undefined): ((step: number) => void) | undefined {
  if (value === undefined || value === '') return
  const limit = Number(value)
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('DSH_MAX_MODEL_STEPS must be a positive integer.')
  return (step) => {
    if (step > limit) throw new Error('Model step budget reached (' + String(limit) + '). Review tool evidence before continuing.')
  }
}

interface Frame { type: string; seq: number; data: unknown }
interface Check { command: string; ref: string; code: number | null; status: 'passed' | 'failed' | 'unverified' }
interface Call { name: string; command?: string; path?: string; background: boolean }
const verification = [
  /^node (?:--test(?: [\w./-]+)*|[\w./-]*[.-](?:spec|test)\.[cm]?[jt]s)$/u,
  /^(?:pnpm|npm|yarn|bun) (?:run )?(?:test|check|lint|typecheck|build)[:\w.-]*(?: [\w./-]+)*$/u,
  /^(?:cargo (?:test|check)|(?:python -m )?pytest|go test)(?: [\w./-]+)*$/u,
]

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
}
/** Summarizes tool receipts for the current turn.
 */
export class WorkEvidence {
  private readonly calls = new Map<string, Call>()
  private readonly paths = new Set<string>()
  private readonly checks: Check[] = []
  private readonly failures = new Map<string, string>()
  private turnReason = ''
  private lastFileChange = -1
  constructor(private readonly legacyShellMarkers = false) {}
  /** Clear evidence before observing another turn.
   */
  reset(): void {
    this.calls.clear()
    this.paths.clear()
    this.checks.length = 0
    this.failures.clear()
    this.turnReason = ''
    this.lastFileChange = -1
  }
  /** Process a committed session event.
   * @param event - Event with its session sequence number.
   */
  observe(event: Frame): void {
    if (event.type === 'turn/start') { this.reset(); return }
    const data = record(event.data)
    if (event.type === 'turn/end') {
      const reason = record(data.reason).kind
      this.turnReason = typeof reason === 'string' ? reason : ''
      return
    }
    if (event.type !== 'tool/call' && event.type !== 'tool/result') return
    const message = record(data.message)
    const first = Array.isArray(message.content) ? record(message.content[0]) : {}
    const result = first.type === 'tool-result' ? first : message
    const id = data.callId ?? result.toolCallId
    if (typeof id !== 'string') return
    const key = JSON.stringify([data.turn, data.step, id])
    if (event.type === 'tool/call') {
      let args = record(data.arguments)
      if (typeof data.arguments === 'string') {
        try { args = record(JSON.parse(data.arguments)) } catch { return }
      }
      const command = typeof args.command === 'string' ? args.command.trim() : ''
      this.calls.set(key, {
        name: String(data.name), background: args.run_in_background === true,
        ...(command.length <= 200 && verification.some(pattern => pattern.test(command)) ? { command } : {}),
        ...(typeof args.file_path === 'string' ? { path: args.file_path } : {}),
      })
      return
    }
    const call = this.calls.get(key)
    if (!call) return
    this.calls.delete(key)
    const ref = '#' + String(event.seq)
    const operation = call.name + (call.path ? ' ' + call.path : '')
    const errorCode = record(data.error).code
    if (result.isError === true) this.failures.set(operation, operation + ' ' + (typeof errorCode === 'string' ? errorCode : 'error') + ' ' + ref)
    else this.failures.delete(operation)
    if (result.isError === false && (call.name === 'edit' || call.name === 'write') && call.path) {
      this.paths.add(call.path)
      this.lastFileChange = event.seq
    }
    if (!call.command || call.background || (call.name !== 'bash' && call.name !== 'pwsh')) return
    const exit = record(record(data.meta).processExit)
    let code = typeof exit.code === 'number' ? exit.code : null
    let interrupted = Boolean(exit.aborted || exit.timedOut)
    // The pinned terminal Host appends a nonzero exit / signal marker after all output.
    // Only interpret its foreground shell projection, never an assistant assertion.
    if (this.legacyShellMarkers && !('code' in exit) && result.isError === false && Array.isArray(result.content)) {
      const text = record(result.content[0]).text
      if (typeof text === 'string' && text.length > 0 && result.content.length === 1) {
        const suffix = /\[exit code: (-?\d+|null)\]\s*$/u.exec(text)
        interrupted = /\[(?:killed by signal: [^\]]+|timed out after \d+ms)\](?:\s*\[exit code: [^\]]+\])?\s*$/u.test(text)
        code = suffix ? (suffix[1] === 'null' ? null : Number(suffix[1])) : interrupted ? null : 0
      }
    }
    const status = result.isError === true || interrupted || (code !== null && code !== 0)
      ? 'failed' : code === 0 && result.isError === false ? 'passed' : 'unverified'
    this.checks.push({ command: call.command, ref, code, status })
  }

  private currentChecks(): Check[] {
    return this.checks.map(check => check.status === 'passed' && Number(check.ref.slice(1)) < this.lastFileChange
      ? { ...check, status: 'unverified' } : check)
  }
  /** Collect the current verification state.
   * @returns Checks, changes and unresolved errors.
   */
  report(): { turn: string; changedByFileTools: string[]; verification: string; checks: Check[]; outstandingToolErrors: string[] } {
    const latest = new Map(this.currentChecks().map(check => [check.command, check]))
    const verification = !latest.size ? 'not-run' : [...latest.values()].some(x => x.status === 'failed')
      ? 'failed' : [...latest.values()].every(x => x.status === 'passed') ? 'passed' : 'unverified'
    return { turn: this.turnReason || 'in-progress', changedByFileTools: [...this.paths], verification,
      checks: this.checks.slice(-24), outstandingToolErrors: [...this.failures.values()].slice(-12) }
  }
  /** Only an acknowledged, directly observed verification can become a project candidate.
   * @param workspace - Receiving project.
   * @param home - Local memory storage home.
   * @param source - Session that produced the evidence.
   */
  propose(workspace: string, home: string, source: string): void {
    if (this.turnReason !== 'completed') return
    for (const check of new Map(this.currentChecks().map(check => [check.command, check])).values()) {
      if (check.status === 'passed') chatMemory({ workspace, home, source: source + check.ref,
        text: '/memory propose procedure 验证命令 = ' + check.command })
    }
  }
  /** Render verification for the terminal.
   * @returns Human-readable check results.
   */
  format(): string {
    const result = this.report()
    return ['Verification · ' + result.verification,
      ...result.checks.map(c => c.command + ' · ' + c.status + (c.code === null ? '' : ' (exit ' + String(c.code) + ')') + ' ' + c.ref),
      ...result.changedByFileTools.map(path => 'Edited · ' + path), ...result.outstandingToolErrors].join('\n')
  }
}
