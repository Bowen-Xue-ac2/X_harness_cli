import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startMockLlmServer } from '@deepseek-ai/dsh-llm-mock-server'
import { expect, it } from 'vitest'
import { terminalFixtureEnv } from './terminal-fixture.ts'
import { launch, shellEnvironment } from './terminal-tty.ts'

it.runIf(process.platform==='win32')('opens the matching journal result from a 100 KB file by its provider call id',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dscli-long-result-')),cwd=join(root,'scope')
  await mkdir(cwd)
  await writeFile(join(cwd,'build.log'),'info okay\n'.repeat(6000)+'ERROR source.ts:275\n'+'info okay\n'.repeat(6000))
  const key='log-fixture'
  const model=await startMockLlmServer({ apiKey:key,sequence:['tool_call_success','success'],toolName:'grep',
    toolArguments:JSON.stringify({ pattern:'ERROR',path:'build.log' }),successText:'FOUND_LOG' })
  let term:ReturnType<typeof launch>|undefined
  try{
    term=launch('pwsh.exe',cwd,await shellEnvironment(root,await terminalFixtureEnv(join(root,'home'),model.baseURL,key)),'--cwd . --permission read-only')
    await term.until('read-only on');term.send('Locate the failing line in build.log\r');await term.until('FOUND_LOG')
    const request=model.requests.at(-1)!.body as { messages:{ role:string;tool_call_id?:string;content:unknown }[] }
    const result=request.messages.find(m=>m.role==='tool')
    expect(String(result?.content)).toContain('source.ts:275')
    expect(result?.tool_call_id).toBeTruthy()
    const mark=term.mark()
    term.send('/activity find '+String(result?.tool_call_id)+' ERROR\r')
    await term.until('output line',mark);await term.until('source.ts:275',mark)
    term.send('/exit\r');expect(await term.exit()).toBe(0)
  }finally{await term?.stop();await model.close();await rm(root,{ recursive:true,force:true,maxRetries:3,retryDelay:100 })}
},60000)
