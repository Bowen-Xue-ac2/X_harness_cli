import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { startMockLlmServer } from '@deepseek-ai/dsh-llm-mock-server'
import { expect, it } from 'vitest'
import { terminalFixtureEnv } from './terminal-fixture.ts'
import { launch, shellEnvironment } from './terminal-tty.ts'

const exec = promisify(execFile)
it.runIf(process.platform === 'win32')('shares confirmed memory across PowerShell, Git Bash and headless with scoped requests', async () => {
  const root = await mkdtemp(join(tmpdir(),'dsh-memory-e2e-'))
  const key = 'memory-fixture-key'
  const server = await startMockLlmServer({ apiKey:key, sequence:['success'], repeatLast:true, successText:'CHECKED_MEMORY_FIXTURE' })
  const home=join(root,'home'), a=join(root,'project-a'), b=join(root,'project-b')
  let pty: ReturnType<typeof launch> | undefined
  try {
    for(const cwd of [a,b]) {
      await mkdir(join(cwd,'.git'),{ recursive:true })
      await writeFile(join(cwd,'AGENTS.md'), 'Fixture scope '+(cwd===a?'PROJECT_ALPHA_ONLY':'PROJECT_BETA_ONLY'))
    }
    const env = await shellEnvironment(root,{ ...await terminalFixtureEnv(home,server.baseURL,key),DSH_AGENTS_HOME:join(root,'isolated-skills') })
    await writeFile(join(home,'cordis.patch.yml'), JSON.stringify([{ id:'session-title-llm', disabled:true }]))
    const bin=process.env.DS_CLI_TEST_INSTALL_DIR ? join(process.env.DS_CLI_TEST_INSTALL_DIR,'node_modules/@deepseek-ai/dsh/lib/bin.js') : fileURLToPath(new URL('../lib/bin.js',import.meta.url))
    async function headless(cwd:string,prompt:string) {
      const result=await exec(process.execPath,[bin,'--profile','headless','--json',prompt],{ cwd,env:{ ...env,DEEPSEEK_API_KEY:key,DEEPSEEK_BASE_URL:server.baseURL },timeout:25000 })
      return (JSON.parse(result.stdout.trim().split('\n').at(-1)!) as { text: string }).text
    }
    pty=launch('pwsh.exe',a,env,'--cwd . --permission read-only')
    await pty.until('read-only on')
    pty.send('记住本项目用命令 alpha-verify 验证\r')
    await pty.until('Saved #1')
    pty.send('/exit\r')
    expect(await pty.exit()).toBe(0)
    expect(server.requests).toHaveLength(0)
    await headless(a,'How do we test this project?')
    const first=JSON.stringify(server.requests.at(-1)?.body)
    expect(first).toContain('alpha-verify')
    expect(first).toContain('PROJECT_ALPHA_ONLY')
    const nested=join(a,'src')
    const plain=join(root,'plain')
    await mkdir(nested);await mkdir(plain)
    await headless(nested,'Which verification command applies here?')
    expect(JSON.stringify(server.requests.at(-1)?.body)).toContain('alpha-verify')
    await headless(plain,'Which verification command applies here?')
    expect(JSON.stringify(server.requests.at(-1)?.body)).not.toContain('alpha-verify')
    await headless(b,'How do we test this project?')
    expect(JSON.stringify(server.requests.at(-1)?.body)).not.toContain('alpha-verify')
    expect(await headless(a,'/memory save procedure 验证命令 = revised-check')).toContain('Saved #2')
    pty=launch('bash.exe',a,env,'--cwd . --permission read-only')
    await pty.until('read-only on')
    pty.send('How should I run the tests?\r')
    await pty.until('CHECKED_MEMORY_FIXTURE')
    const request=JSON.stringify(server.requests.at(-1)?.body)
    expect(request).toContain('revised-check')
    expect(request).not.toContain('alpha-verify')
    pty.send('/memory forget 2\r')
    await pty.until('Removed #2')
    pty.send('/exit\r')
    expect(await pty.exit()).toBe(0)
    await headless(a,'How should I run the tests?')
    expect(JSON.stringify(server.requests.at(-1)?.body)).not.toContain('revised-check')
  } finally {
    await pty?.stop()
    await server.close()
    await rm(root,{ recursive:true,force:true,maxRetries:4,retryDelay:200 })
  }
}, 120_000)
