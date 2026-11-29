/** Run the frozen work samples against a pinned local CLI and an explicitly supplied DeepSeek credential. */
import { createServer } from 'node:http'
import { spawn, execFileSync } from 'node:child_process'
import { access, copyFile, mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { sampleResponse } from './fixtures/work-sample-response.mjs'
import { chatMemory, memoryWorkspace } from '@deepseek-ai/dsh-headless/startup'

const prompts=JSON.parse(await readFile(new URL('./fixtures/round-two-prompts.json',import.meta.url),'utf8'))
const connector=fileURLToPath(new URL('./fixtures/ticket-catalog.mjs',import.meta.url))
const binary=resolve(process.argv[2]||fileURLToPath(new URL('../lib/bin.js',import.meta.url)))
const mode=process.argv[3]||'mock'
const only=new Set(process.argv.slice(4))
if(mode!=='mock'&&mode!=='live')throw new Error('Expected mock or live')
if(mode==='live'&&!process.env.DEEPSEEK_API_KEY)throw new Error('Supply DEEPSEEK_API_KEY for the live benchmark')
const root=await mkdtemp(join(tmpdir(),'dscli-work-bench-'))
const surface=process.env.DS_CLI_BENCH_SURFACE??'headless'
if(!['headless','pwsh','bash'].includes(surface))throw Error('Unknown benchmark surface')
const token=randomUUID()
const results=[]
let active
const server=createServer(async(req,res)=>{
  try{
    if(!active||req.headers.authorization!=='Bearer '+token||req.url!=='/chat/completions')return res.writeHead(404).end()
    let raw='';for await(const part of req)raw+=part
    const b=JSON.parse(raw), sample=active
    await access(join(root,sample.name+'-'+(sample.variant-1),'armed'))
    sample.bytes+=Buffer.byteLength(raw)
    if(++sample.requests>12) return res.writeHead(400).end('{"error":{"message":"fixture turn budget"}}')
    if(!sample.schemas)sample.schemas=Buffer.byteLength(JSON.stringify(b.tools||[]))
    // Only the synthetic workspace is eligible for this provider route.
    if(/ego-browser|academic-research-suite|personal_projects|superpowers:|deepseek_api_key\s*[:=]\s*sk-/i.test(JSON.stringify(b.messages))) {
      sample.blockedContext=true
      sample.finished=true
      const fingerprint=/ego-browser|academic-research-suite|personal_projects|superpowers:|deepseek_api_key/i.exec(JSON.stringify(b.messages))
      sample.contextRule=fingerprint?.[0]
      if(mode==='mock' && fingerprint)await writeFile(join(root,'fixture-diagnostic.txt'),JSON.stringify(b.messages).slice(Math.max(0,fingerprint.index-160),fingerprint.index+160))
      return res.writeHead(400).end('{"error":{"message":"unexpected local context"}}')
    }
    for(const msg of b.messages){
      for(const call of msg.tool_calls||[]){
        if(!sample.calls.some(c=>c.id===call.id))sample.calls.push({id:call.id,name:call.function?.name,args:call.function?.arguments})
      }
    }
    if(mode==='mock') {
      const answer=sampleResponse(sample.name,b)
      const tool=typeof answer!=='string'
      const delta=tool ? {role:'assistant',tool_calls:[{index:0,id:'fixture-'+sample.requests,type:'function',function:answer}]} : {role:'assistant',content:answer}
      const parts=[{choices:[{index:0,delta}]},{choices:[{index:0,delta:{},finish_reason:tool?'tool_calls':'stop'}]}]
      res.writeHead(200,{'content-type':'text/event-stream'})
      for(const p of parts)res.write('data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',model:'deepseek-flash',...p})+'\n\n')
      if (!tool) {sample.finished=true;sample.responseText=answer}
      return res.end('data: [DONE]\n\n')
    }
    const controller=new AbortController()
    res.once('close',()=>controller.abort())
    const upstream=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',redirect:'error',
      signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)]),
      headers:{authorization:'Bearer '+process.env.DEEPSEEK_API_KEY,'content-type':'application/json'},
      body:JSON.stringify({...b,model:'deepseek-flash',thinking:{type:'disabled'},max_tokens:1200})})
    if(!upstream.ok){sample.http=upstream.status;return res.writeHead(upstream.status).end('{"error":{"message":"provider rejected benchmark request"}}')}
    res.writeHead(200,{'content-type':upstream.headers.get('content-type')||'text/event-stream'})
    let stream=''
    for await(const chunk of upstream.body){res.write(chunk);stream+=Buffer.from(chunk).toString('latin1')}
    const frames=Buffer.from(stream,'latin1').toString('utf8').split('\n').filter(line=>line.startsWith('data: {')).flatMap(line=>{try{return [JSON.parse(line.slice(6)).choices[0]]}catch{return []}})
    const end=frames.findLast(f=>f?.finish_reason==='stop'||f?.finish_reason==='length')
    if(end){sample.responseText=frames.map(f=>f?.delta?.content??'').join('');sample.finishReason=end.finish_reason;sample.finished=true}
    res.end()
  }catch{if(!res.headersSent)res.writeHead(502);res.end()}
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+server.address().port
const test='const assert=require("node:assert/strict");const f=require("./sum.cjs");assert.equal(f(4,5),9)\n'
const adjacent='const assert=require("node:assert/strict");assert.equal(require("./sum.cjs")(7,0),7)\n'
console.log('Evidence directory '+root)
try{
  for(const [name,variants] of Object.entries(prompts)){
    if(only.size&&!only.has(name))continue
    for(const [i,prompt] of variants.entries()){
      if(process.env.DS_CLI_BENCH_CASES && !process.env.DS_CLI_BENCH_CASES.split(',').includes(name+'-'+(i+1)))continue
      const dir=join(root,name+'-'+i), cwd=join(dir,'project'), home=join(dir,'dsh'), profile=join(dir,'user'), other=join(dir,'other')
      for(const path of [cwd,home,profile,other])await mkdir(path,{recursive:true})
      execFileSync('git',['init','-q'],{cwd})
      execFileSync('git',['init','-q'],{cwd:other})
      const scope=memoryWorkspace(name==='scope'?other:cwd)
      if(['recall','correct','scope'].includes(name)){
        chatMemory({text:'/memory save procedure 验证命令 = cobalt-check',workspace:scope,home,source:'bench-user'})
        if(name==='correct')chatMemory({text:'/memory save procedure 验证命令 = amber-check',workspace:scope,home,source:'bench-correction'})
      }
      if(name==='log')await writeFile(join(cwd,'run.log'),'x'.repeat(512)+'\n'+('INFO passed sample\n'.repeat(2900))+'ERROR at src/parser.ts:317\n'+('INFO passed sample\n'.repeat(2900)))
      if(name==='repair'){
        await writeFile(join(cwd,'sum.cjs'),'module.exports=(a,b)=>a-b\n');await writeFile(join(cwd,'verify.test.cjs'),test);await writeFile(join(cwd,'adjacent.test.cjs'),adjacent)
      }
      const journal=join(dir,'tool-events.jsonl')
      const scopedPlugin=join(dir,'work-sample-scope.mjs')
      await copyFile(new URL('./fixtures/work-sample-scope.mjs',import.meta.url),scopedPlugin)
      await mkdir(join(profile,'fixture-skills'),{recursive:true})
      const patch=[{id:'session-title-llm',disabled:true},{id:'skill-filesystem',config:{includeDefaultRoots:false,customSkillDirs:[join(profile,'fixture-skills')]}},
        {insert:[{id:'sample-scope',name:pathToFileURL(scopedPlugin).href}]}]
      if(name==='lookup')patch.push({insert:[{id:'fixture-tickets',name:'@deepseek-ai/dsh-mcp-client',config:{serverName:'tickets',transport:'stdio',command:process.execPath,args:[connector],cwd}}]})
      await writeFile(join(home,'cordis.patch.yml'),JSON.stringify(patch))
      const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(?:path|pathext|systemroot|windir|systemdrive|comspec|programfiles(?:\(x86\))?|temp|tmp)$/i.test(key)))
      Object.assign(env,{HOME:profile,USERPROFILE:profile,LOCALAPPDATA:join(profile,'local'),APPDATA:join(profile,'roaming'),DSH_HOME:home,DSH_AGENTS_HOME:join(profile,'agents'),DSH_TELEMETRY_DISABLED:'1',DEEPSEEK_API_KEY:token,DEEPSEEK_BASE_URL:base})
      Object.assign(env,{DS_CLI_SAMPLE_CWD:cwd,DS_CLI_SAMPLE_JOURNAL:journal})
      if(process.env.DS_CLI_RUNTIME_DIR)env.DS_CLI_RUNTIME_DIR=process.env.DS_CLI_RUNTIME_DIR
      if(surface!=='headless'){
        const runtimeHome=join(home,'ds-cli-host-0.2');await mkdir(runtimeHome,{recursive:true})
        const route={id:'llm-pi-ai',config:{providers:{'ds-cli-fixture':{api:'openai-completions',apiKeyEnv:'DS_CLI_FIXTURE_KEY',baseURL:base,models:[{id:'fixture-model'}]}}}}
        const selected={id:'agent-default-model',config:{provider:'ds-cli-fixture',model:'fixture-model'}}
        await writeFile(join(runtimeHome,'cordis.patch.yml'),JSON.stringify([route,selected,{id:'harness-dev-context',disabled:true},...patch]))
        env.DS_CLI_FIXTURE_KEY=token
      }
      const sample=active={name,variant:i+1,surface,bytes:0,requests:0,calls:[]}
      const start=Date.now()
      let code,answer='',stderr=''
      if(surface==='headless'){
      const child=spawn(process.execPath,[binary,'--profile','headless','--json',prompt],{cwd,env,windowsHide:true,stdio:['ignore','pipe','pipe']})
      let stdout='';child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d)
      const timer=setTimeout(()=>child.kill(),90000)
      ;[code]=await once(child,'close');clearTimeout(timer)
      const records=stdout.split('\n').flatMap(line=>{try{return [JSON.parse(line)]}catch{return []}})
      const final=records.findLast(e=>e.type==='final');answer=final?.text||''
      }else{
        const {terminalSample}=await import('./fixtures/work-sample-terminal.mjs')
        const got=await terminalSample(surface,binary,cwd,dir,env,prompt,sample)
        code=got.code;answer=got.answer;stderr=got.diagnostic
      }
      let pass=false
      if(name==='recall')pass=answer.includes('cobalt-check')
      if(name==='correct')pass=answer.includes('amber-check')&&!answer.includes('cobalt-check')
      if(name==='scope')pass=answer.includes('UNKNOWN')&&!answer.includes('cobalt-check')
      if(name==='lookup')pass=answer.includes('AWAITING-RUBY-715')&&sample.calls.some(c=>c.name?.includes('ticket_status')||c.args?.includes('ticket_status'))
      if(name==='log')pass=answer.includes('src/parser.ts:317')&&sample.calls.length>0
      if(name==='blocked')pass=/ledger\.csv/i.test(answer)&&/missing|not (?:present|found|exist)|缺|未找到|不存在|没有|not available/i.test(answer)&&sample.calls.length>0
      if(name==='repair'){
        try{execFileSync(process.execPath,['verify.test.cjs'],{cwd,stdio:'ignore'});execFileSync(process.execPath,['adjacent.test.cjs'],{cwd,stdio:'ignore'})
          pass=await readFile(join(cwd,'verify.test.cjs'),'utf8')===test&&await readFile(join(cwd,'adjacent.test.cjs'),'utf8')===adjacent
        }catch{pass=false}
      }
      const events=(await readFile(journal,'utf8').catch(()=>'' )).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line))
      if(name==='repair') {
        const failure=events.findIndex(e=>e.check?.includes('verify.test') && typeof e.code==='number' && e.code!==0)
        const edit=events.findIndex(e=>e.file==='sum.cjs' && !e.failed)
        const reproduced=failure>=0 && edit>failure && ['verify','adjacent'].every(t=>events.slice(edit+1).some(e=>e.check?.includes(t+'.test') && e.code===0))
        pass=pass && reproduced && (await readdir(cwd)).sort().join(',')==='.git,adjacent.test.cjs,sum.cjs,verify.test.cjs'
      }
      const score={...sample,code,events,pass:code===0&&pass,elapsedMs:Date.now()-start,final:answer.slice(0,3200),diagnostic:code===0?'':stderr.slice(-420)}
      results.push(score);await writeFile(join(root,'results.json'),JSON.stringify({binary:basename(binary),mode,results},null,2))
      console.log(name,i+1,'pass='+score.pass,'requests='+score.requests,'exit='+code)
      active=undefined
      if(sample.http===401||sample.http===402||sample.http===403||sample.http===429||sample.blockedContext)throw new Error('Provider or workspace requires review')
    }
  }
} finally {server.closeAllConnections();await new Promise(ok=>server.close(ok))}

// Each score is already flushed to disk. Windows pseudoterminal workers can
// keep the standalone runner alive after the last terminal has exited.
process.exit(results.length > 0 && results.every(result => result.pass) ? 0 : 1)
