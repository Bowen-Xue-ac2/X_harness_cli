import { mkdtemp,mkdir,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startMockLlmServer } from '@deepseek-ai/dsh-llm-mock-server'
import { expect,it,vi } from 'vitest'
import { terminalFixtureEnv } from './terminal-fixture.ts'
import { launch,shellEnvironment } from './terminal-tty.ts'

it.runIf(process.platform==='win32')('resolves the same selected skill to each project and loads its body only on invocation', async()=>{
  const root=await mkdtemp(join(tmpdir(),'dscli-skill-origin-')),home=join(root,'home')
  const key='origin-key'
  const server=await startMockLlmServer({ apiKey:key,sequence:['success'],repeatLast:true,successText:'SCOPE_PROBE_COMPLETE' })
  let term:ReturnType<typeof launch>|undefined
  try{
    const env=await shellEnvironment(root,{ ...await terminalFixtureEnv(home,server.baseURL,key),DSH_AGENTS_HOME:join(root,'agents') })
    for(const [i,name] of ['ALPHA','BETA'].entries()){
      const cwd=join(root,name),dir=join(cwd,'.agents','skills','scope-review')
      await mkdir(join(cwd,'.git'),{ recursive:true });await mkdir(dir,{ recursive:true })
      await writeFile(join(dir,'SKILL.md'),'---\nname: scope-review\ndescription: INDEX_'+name+'\n---\n\nBODY_'+name+'_ONLY\n')
      term=launch(i===0?'pwsh.exe':'bash.exe',cwd,env,'--cwd . --permission read-only')
      await term.until('read-only on')
      term.send('Name available skills.\r');await term.until('SCOPE_PROBE_COMPLETE')
      const first=JSON.stringify(server.requests.at(-1)?.body)
      expect(first).toContain('INDEX_'+name);expect(first).not.toContain('BODY_'+name+'_ONLY')
      const mark=term.mark()
      const prior=server.requests.length
      term.send('$');await term.until('$scope-review',mark)
      term.send('scope-rev');await term.until('› $scope-review',mark);term.send('\r');await term.until('❯ $scope-review',mark)
      term.send('Apply the project skill.\r')
      await vi.waitFor(()=>{
        expect(server.requests.length).toBeGreaterThan(prior)
      },{ timeout:12000 })
      await term.until('SCOPE_PROBE_COMPLETE',mark)
      const second=JSON.stringify(server.requests.at(-1)?.body)
      expect(second).toContain('BODY_'+name+'_ONLY')
      expect(second).not.toContain('BODY_'+(i===0?'BETA':'ALPHA')+'_ONLY')
      term.send('/exit\r');expect(await term.exit()).toBe(0)
    }
  }finally{await term?.stop();await server.close();await rm(root,{ recursive:true,force:true,maxRetries:3,retryDelay:100 })}
},110000)
