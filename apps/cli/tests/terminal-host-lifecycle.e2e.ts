import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execa } from 'execa'
import { expect, it, vi } from 'vitest'
import { launch, shellEnvironment, terminalHost } from './terminal-tty.ts'

it.runIf(process.platform === 'win32').each(['pwsh.exe', 'bash.exe'] as const)(
  '%s starts a terminal-owned Host despite old state, rejects a second writer and resumes the session',
  async (shell) => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-foreground-'))
    const cwd = join(root, 'work')
    const dshHome = join(root, 'home')
    const control = join(dshHome, 'ds-cli-host-0.2', '.terminal-host')
    await mkdir(cwd)
    await mkdir(control, { recursive: true })
    await writeFile(join(control, 'state.json'), 'old incomplete state')
    await writeFile(join(control, 'lease'), '')
    await writeFile(join(control, 'recovery'), '')
    const env = await shellEnvironment(root, { DSH_HOME: dshHome })
    let first: ReturnType<typeof launch> | undefined
    let second: ReturnType<typeof launch> | undefined
    try {
      first = launch(shell, cwd, env, '--cwd . --mode standard --permission read-only')
      await first.until('read-only on', 0, 40_000)
      const id = /session-[\da-f-]{36}/u.exec(first.output())?.[0]
      if (id === undefined) throw new Error('Missing session ID')
      second = launch(shell, cwd, env, '--cwd . --mode standard --permission read-only')
      await second.until('Another Host owns this DSH profile.')
      expect(await second.exit()).toBe(1)
      first.send('/exit\r')
      expect(await first.exit()).toBe(0)
      second = launch(shell, cwd, env, '--resume ' + id)
      await second.until('read-only on', 0, 40_000)
      expect(second.output()).toContain(id)
      second.send('/exit\r')
      expect(await second.exit()).toBe(0)
      expect(await readFile(join(control, 'state.json'), 'utf8')).toBe('old incomplete state')
    } finally {
      await second?.stop()
      await first?.stop()
      await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
    }
  },
)

it('releases live profile ownership when the owning CLI dies without cleanup', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-owner-exit-'))
  const env = { ...process.env, DSH_HOME: join(root, 'home') }
  const script = [
    'const { openTerminalHost } = await import(' + JSON.stringify(terminalHost) + ')',
    'const host = await openTerminalHost({ cwd: process.cwd(), signal: new AbortController().signal })',
    'process.stdout.write("owned\\n")',
    'if (process.argv[1] === "hold") await new Promise(resolve => setInterval(resolve, 100_000))',
    'await host.dispose()',
  ].join('\n')
  const run = (mode: string) => execa(process.execPath, ['--input-type=module', '--eval', script, mode], {
    cwd: root, env, reject: false, timeout: 50_000, cleanup: false,
  })
  const owner = run('hold')
  let ownerExited = false
  const finished = owner.finally(() => { ownerExited = true })
  let output = ''
  owner.stdout?.on('data', (data: Buffer) => { output += data.toString() })
  try {
    await vi.waitFor(() => { expect(output).toContain('owned') }, { timeout: 40_000 })
    owner.kill('SIGKILL')
    await finished
    const deadline = Date.now() + 17_000
    for (;;) {
      const next = await run('release')
      if (next.exitCode === 0) {
        expect(next.stdout).toBe('owned')
        break
      }
      if (!next.stderr.includes('Another Host owns this DSH profile.') || Date.now() > deadline) throw new Error(next.stderr)
      await new Promise(resolve => setTimeout(resolve, 250))
    }
  } finally {
    if (!ownerExited) owner.kill('SIGKILL')
    await finished
    await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
  }
})

it('starts and explicitly restarts a shared Host with a new generation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-shared-restart-'))
  const env = { ...process.env, DSH_HOME: join(root, 'home') }
  const bin = fileURLToPath(new URL('bin.js', terminalHost))
  const run = (...args: string[]) => execa(process.execPath, [bin, 'host', ...args], {
    cwd: root, env, timeout: 70_000, reject: false,
  })
  const status = (output: string) => JSON.parse(output) as { status: string; generation: string }
  try {
    const started = await run('restart', '--yes')
    expect(started.exitCode, started.stderr).toBe(0)
    const first = status(started.stdout)
    expect(first.status).toBe('ready')
    const refused = await run('restart')
    expect(refused.stderr).toContain('dsh host restart --yes')
    expect(status((await run('status')).stdout).generation).toBe(first.generation)
    const restarted = await run('restart', '--yes')
    expect(restarted.exitCode, restarted.stderr).toBe(0)
    const second = status(restarted.stdout)
    expect(second.status).toBe('ready')
    expect(second.generation).not.toBe(first.generation)
  } finally {
    const stopped = await run('stop', '--yes')
    expect(stopped.exitCode, stopped.stderr).toBe(0)
    await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
  }
})
