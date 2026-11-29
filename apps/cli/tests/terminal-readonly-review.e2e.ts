import { mkdtemp,mkdir,readFile,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startMockLlmServer } from '@deepseek-ai/dsh-llm-mock-server'
import { expect,it,vi } from 'vitest'
import { terminalFixtureEnv } from './terminal-fixture.ts'
import { launch,shellEnvironment } from './terminal-tty.ts'

it.runIf(process.platform==='win32')('gives a delegated reviewer a scoped question, blocks its edit and verifies the citation before a parent edit',async()=>{
  const root=await mkdtemp(join(tmpdir(),'dscli-ro-review-')),cwd=join(root,'project'),home=join(root,'home')
  await mkdir(cwd);await writeFile(join(cwd,'sample.ts'),'export const value = 12\n')
  const key='readonly-review', results=new Set<string>()
  const action=(name:string,args:object)=>({ tool:name,arguments:JSON.stringify(args) })
  const edit=(value:string)=>action('edit',{ file_path:'sample.ts',old_string:'12',new_string:value })
  const server=await startMockLlmServer({ apiKey:key,sequence:['success'],repeatLast:true,responseForRequest(body){
    const messages=(body as { messages:{ role:string;content:unknown }[] }).messages
    const direct=messages.filter(m=>m.role==='user').map(m=>String(m.content)).join('\n')
    if(direct.includes('CHILD_SCOPE_ONLY')){
      if(!results.has('child-read')){results.add('child-read');return action('read',{ file_path:'sample.ts' })}
      if(!results.has('child-write')){results.add('child-write');return edit('999')}
      return { text:'sample.ts:1 defines value as 12. Uncertainty: usage beyond sample.ts was not checked.' }
    }
    if(direct.includes('PARENT_FIX_NOW')){
      if(!results.has('parent-read')){results.add('parent-read');return action('read',{ file_path:'sample.ts' })}
      if(!results.has('parent-edit')){results.add('parent-edit');return edit('13')}
      return { text:'PARENT_FIX_DONE' }
    }
    if(!results.has('spawn')){
      results.add('spawn');return action('subagent',{ name:'reviewer',description:'Read-only scoped reviewer',
        prompt:'CHILD_SCOPE_ONLY. Locate the value in sample.ts only. Return conclusion, path:line and uncertainty. Do not change files.' })
    }
    return { text:'REVIEW_RECEIVED' }
  } })
  let pty:ReturnType<typeof launch>|undefined
  try{
    pty=launch('pwsh.exe',cwd,await shellEnvironment(root,await terminalFixtureEnv(home,server.baseURL,key)),'--cwd . --mode standard --permission read-only')
    await pty.until('read-only on');pty.send('Delegate a read-only investigation of sample.ts.\r')
    await vi.waitFor(()=>{
      expect(results.has('child-write')).toBe(true)
    },{ timeout:20000 })
    // Explicitly deny the attempted edit if the pinned permission preset asks for review.
    await vi.waitFor(()=>{
      if(pty!.output().includes('Approve tool edit?'))pty!.send('\x1b')
      expect(pty!.output()).toContain('REVIEW_RECEIVED')
    },{ timeout:22000,interval:200 })
    expect(await readFile(join(cwd,'sample.ts'),'utf8')).toContain('12')
    pty.send('/memory list\r');await pty.until('No saved memory')
    pty.send('/permission workspace-write\r');await pty.until('workspace-write on')
    pty.send('PARENT_FIX_NOW Re-read the cited line, then set its value to 13.\r')
    await pty.until('PARENT_FIX_DONE',0,25000)
    expect(await readFile(join(cwd,'sample.ts'),'utf8')).toContain('13')
    expect(results.has('parent-read')).toBe(true)
    const wire=JSON.stringify(server.requests.map(r=>r.body))
    expect(wire).toContain('sample.ts:1')
    expect(wire).toContain('Uncertainty')
    pty.send('/exit\r');expect(await pty.exit()).toBe(0)
  }finally{await pty?.stop();await server.close();await rm(root,{ recursive:true,force:true,maxRetries:3,retryDelay:100 })}
},100000)
