import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { startMockLlmServer } from '@deepseek-ai/dsh-llm-mock-server'
import { terminalFixtureEnv } from './terminal-fixture.ts'
import { launch, shellEnvironment } from './terminal-tty.ts'

const exec = promisify(execFile)
type Action = [string, Record<string, unknown>]
const bin = fileURLToPath(new URL('../lib/bin.js',import.meta.url))
const key = 'work-fixture-key'
async function exercise(
  cwd: string, prompt: string, actions: Action[], options: { code?: boolean; lsp?: boolean; terminal?: boolean } = {},
) {
  const root=await mkdtemp(join(tmpdir(),'dscli-work-e2e-')), home=join(root,'home')
  const toolCalls=Object.fromEntries(actions.map(([name,args],i)=>[i+1,{ name,arguments:JSON.stringify(args) }]))
  const server=await startMockLlmServer({ apiKey:key, sequence:[...actions.map(()=>'tool_call_success' as const),'success'],
    toolCalls, successText:'WORK_SAMPLE_COMPLETE' })
  let pty: ReturnType<typeof launch> | undefined
  try {
    const env=await terminalFixtureEnv(home,server.baseURL,key)
    const patch: object[]=[{ id:'session-title-llm',disabled:true }]
    if(options.lsp)patch.push({ id:'lsp-stdio',disabled:false,config:{ servers:{ ts:{ command:process.execPath,
      args:[fileURLToPath(new URL('./fixtures/symbol-server.mjs',import.meta.url))],extensionToLanguage:{ '.ts':'typescript' } } } } })
    await writeFile(join(home,'cordis.patch.yml'),JSON.stringify(patch))
    let receipt: Record<string,unknown>={}
    if(options.terminal){
      pty=launch('pwsh.exe',cwd,await shellEnvironment(root,{ ...env,DSH_AGENTS_HOME:join(root,'skills') }),'--cwd . --permission workspace-write')
      await pty.until('No messages yet')
      pty.send(prompt+'\r')
      await pty.until('WORK_SAMPLE_COMPLETE',0,35000)
      pty.send('/evidence\r');await pty.until('Verification · passed')
      pty.send('/memory list\r');await pty.until('pending project procedure')
      pty.send('/exit\r');expect(await pty.exit()).toBe(0)
    }else{
      const proc=await exec(process.execPath,[bin,'--profile','headless','--json','--evidence',prompt],{ cwd,timeout:45000,
        env:{ ...process.env,...env,DEEPSEEK_API_KEY:key,DEEPSEEK_BASE_URL:server.baseURL,DSH_AGENTS_HOME:join(root,'skills'),DSH_TOOLS_MODE:options.code?'code':'native' } })
      receipt=(JSON.parse(proc.stdout.trim().split('\n').at(-1)!) as { evidence: Record<string,unknown> }).evidence
    }
    const requests=server.requests.map(r=>r.body as { messages: { role:string;content:unknown }[] })
    const outputs=requests.at(-1)!.messages.filter(m=>m.role==='tool').map(m=>String(m.content))
    return { receipt,outputs,requests:requests.length,bytes:requests.reduce((n,b)=>n+Buffer.byteLength(JSON.stringify(b)),0) }
  } finally {await pty?.stop();await server.close();await rm(root,{ recursive:true,force:true,maxRetries:4,retryDelay:100 })}
}

it('compares native and Code Mode aggregation with the same missing file and source references',async()=>{
  const cwd=await mkdtemp(join(tmpdir(),'dscli-aggregate-'))
  try{
    const names=['a.txt','b.txt','missing.txt']
    await writeFile(join(cwd,names[0]!), '11\n'+'unrelated filler '.repeat(250))
    await writeFile(join(cwd,names[1]!), '17\n'+'unrelated filler '.repeat(250))
    const prompt='Sum the first line of each input file, cite the sources, and identify incomplete inputs.'
    const native=await exercise(cwd,prompt,names.map(file_path=>['read',{ file_path }]))
    const program = "let sum=0; const refs=[], missing=[]; for(const path of ['a.txt','b.txt','missing.txt']){try{const f=await tools.read({file_path:path}); sum+=Number(f.lines[0].text);refs.push(path+':1')}catch{missing.push(path)}} return {sum,refs,missing}"
    const code=await exercise(cwd,prompt,[['run_code',{ code:program,description:'Aggregate validated file entries' }]],{ code:true })
    expect(native.outputs.join('\n')).toMatch(/11/)
    expect(native.outputs.join('\n')).toMatch(/17/)
    expect(native.outputs.join('\n')).toContain('missing')
    expect(code.outputs.join('\n')).toContain('28')
    for(const token of ['a.txt:1','b.txt:1','missing.txt'])expect(code.outputs.join('\n')).toContain(token)
    expect(code.requests).toBe(2);expect(native.requests).toBe(4)
    const measurements={ native:{ bytes:native.bytes,requests:native.requests },code:{ bytes:code.bytes,requests:code.requests } }
    if(process.env.DS_CLI_E2E_METRICS) await writeFile(process.env.DS_CLI_E2E_METRICS,JSON.stringify(measurements))
  }finally{await rm(cwd,{ recursive:true,force:true })}
},90000)

it('locates the defining symbol and caller with the TypeScript service and with import-aware file reads',async()=>{
  const cwd=await mkdtemp(join(tmpdir(),'dscli-symbol-'))
  try{
    await writeFile(join(cwd,'math.ts'),'export function total() { return 7 }\n')
    await writeFile(join(cwd,'decoy.ts'),'export function total() { return 99 }\n')
    await writeFile(join(cwd,'caller.ts'),"import { total } from './math'\nexport const sum = total()\n")
    const prompt='Which total does the caller invoke? Cite the definition and use, with lines.'
    const symbol={ file_path:'caller.ts',line:2,character:21 }
    const semantic=await exercise(cwd,prompt,[['lsp',{ ...symbol,operation:'goToDefinition' }],['lsp',{ ...symbol,operation:'findReferences' }]],{ lsp:true })
    expect(semantic.outputs[0]).toMatch(/math\.ts:1:/)
    expect(semantic.outputs[1]).toMatch(/caller\.ts:2:/)
    expect(semantic.outputs.join('')).not.toContain('decoy')
    const fallback=await exercise(cwd,prompt,[['grep',{ pattern:'total' }],['read',{ file_path:'caller.ts' }],['read',{ file_path:'math.ts' }]])
    expect(fallback.outputs[0]).toContain('decoy.ts')
    expect(fallback.outputs[1]).toContain("from './math'")
    expect(fallback.outputs[1]).toContain('total()')
    expect(fallback.outputs[2]).toContain('return 7')
  }finally{await rm(cwd,{ recursive:true,force:true })}
},90000)

it.runIf(process.platform==='win32')('reads the same process exit contract in headless and terminal',async()=>{
  const cwd=await mkdtemp(join(tmpdir(),'dscli-exit-'))
  try{
    const sh: Action=['pwsh',{ command:'node verify.test.cjs',description:'Run the regression test' }]
    await writeFile(join(cwd,'verify.test.cjs'),'process.exit(1)\n')
    const failed=await exercise(cwd,'Verify the fixture',[sh])
    expect(failed.receipt.verification).toBe('failed')
    await writeFile(join(cwd,'verify.test.cjs'),'process.exit(0)\n')
    const passed=await exercise(cwd,'Verify the fixture',[sh])
    expect(passed.receipt.verification).toBe('passed')
    const none=await exercise(cwd,'Describe the fixture',[])
    expect(none.receipt.verification).toBe('not-run')
    await exercise(cwd,'Verify the fixture',[sh],{ terminal:true })
  }finally{await rm(cwd,{ recursive:true,force:true })}
},120000)
