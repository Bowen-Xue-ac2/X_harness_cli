import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { startMockLlmServer } from '@deepseek-ai/dsh-llm-mock-server'

const exec=promisify(execFile)
const bin=fileURLToPath(new URL('../lib/bin.js',import.meta.url))

it('uses corrected project memory after a real checkpoint and preserves the test, failure location, attempt and raw reference',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dscli-history-')),cwd=join(root,'project'),home=join(root,'home')
  await mkdir(cwd);await mkdir(home)
  await writeFile(join(home,'cordis.patch.yml'),JSON.stringify([{ id:'session-title-llm',disabled:true }]))
  await writeFile(join(cwd,'verify.test.cjs'),"console.log('FAIL parser.ts:317; original build.log:6001'); process.exit(1)")
  const key='history-key'
  const evidence='node verify.test.cjs failed at parser.ts:317. See build.log:6001.'
  const server=await startMockLlmServer({ apiKey:key,sequence:['success'],repeatLast:true,
    responseForRequest(body){
      const wire=JSON.stringify(body)
      if(wire.includes('acting as a compaction engine')){
        if(!wire.includes('build.log:6001')||!wire.includes('verify.test.cjs'))return { text:'MISSING_ORIGINAL' }
        return { text:'Checkpoint. '+evidence }
      }
      if(wire.includes('AFTER_CHECKPOINT'))return { text:wire.includes('amber-check')&&wire.includes(evidence)?'CURRENT_NOTE_AND_FAILURE':'MISSING_CONTEXT' }
      if(wire.includes('FAIL parser.ts:317'))return { text:'Observed a failing test using the command recorded in the transcript.' }
      return { tool:'pwsh',arguments:JSON.stringify({ command:'node verify.test.cjs',description:'Reproduce the failed check' }) }
    } })
  try{
    async function run(prompt:string,id?:string){
      const { stdout }=await exec(process.execPath,[bin,'--profile','headless','--json',...(id?['--session-id',id]:[]),prompt],{ cwd,timeout:35000,
        env:{ ...process.env,DSH_HOME:home,DSH_AGENTS_HOME:join(root,'skills'),DEEPSEEK_API_KEY:key,DEEPSEEK_BASE_URL:server.baseURL } })
      return JSON.parse(stdout.trim().split('\n').at(-1)!) as { text: string; sessionId: string }
    }
    await run('/memory save procedure 验证命令 = old-check')
    const first=await run('Reproduce the failing verification command in verify.test.cjs. '+'synthetic context '.repeat(90))
    await run('/memory save procedure 验证命令 = amber-check',first.sessionId)
    const compact=await run('/compact',first.sessionId)
    expect(compact.text).toMatch(/Compacted \d+ history items/)
    expect((await run('AFTER_CHECKPOINT What is the current verification command and prior failure?',first.sessionId)).text).toBe('CURRENT_NOTE_AND_FAILURE')
    expect((await run('/memory forget 2',first.sessionId)).text).toContain('Removed')
    const after=await run('/memory why old-check')
    expect(after.text).not.toMatch(/amber-check|old-check/)
  }finally{await server.close();await rm(root,{ recursive:true,force:true,maxRetries:3,retryDelay:100 })}
},120000)

it('stops the actual loop at the configured step limit with an unsuccessful exit',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dscli-budget-'))
  const key='budget-key'
  const server=await startMockLlmServer({ apiKey:key,sequence:['tool_call_success'],repeatLast:true,toolName:'glob',toolArguments:'{"pattern":"absent.csv"}' })
  try{
    await writeFile(join(root,'cordis.patch.yml'),JSON.stringify([{ id:'session-title-llm',disabled:true }]))
    const failure=await exec(process.execPath,[bin,'--profile','headless','--json','Validate absent.csv'],{ cwd:root,timeout:25000,
      env:{ ...process.env,DSH_HOME:root,DSH_MAX_MODEL_STEPS:'1',DSH_AGENTS_HOME:join(root,'skills'),DEEPSEEK_API_KEY:key,DEEPSEEK_BASE_URL:server.baseURL } })
      .then(()=>undefined,(e: unknown)=>e as { code:number;stdout:string })
    expect(failure?.code).toBe(1)
    expect(failure?.stdout).toContain('Model step budget reached')
    expect(server.requests).toHaveLength(1)
  }finally{await server.close();await rm(root,{ recursive:true,force:true,maxRetries:3,retryDelay:100 })}
},40000)
