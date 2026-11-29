/** Drive the staged command by name in a real shell and PTY. The provider records only fixture output. */
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdir,readFile,writeFile } from 'node:fs/promises'
import { join,delimiter } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { sampleJournal } from './work-sample-journal.mjs'

const fromRuntime = createRequire(new URL('../../runtime/package.json',import.meta.url))
const fromCli = createRequire(fromRuntime.resolve('ds-cli-runtime/package.json'))
const fromBase = createRequire(fromCli.resolve('@deepseek-ai/dsh-base/package.json'))
const pty = createRequire(fromBase.resolve('@deepseek-ai/dsh-subprocess-local/package.json'))('node-pty')

export async function terminalSample(shell,binary,cwd,dir,env,prompt,sample) {
  const shim=join(dir,'shim')
  await mkdir(shim)
  await writeFile(join(shim,'dsh.ps1'),'& $env:DS_CLI_NODE $env:DS_CLI_BINARY @args\nexit $LASTEXITCODE\n')
  await writeFile(join(shim,'dsh'),'#!/usr/bin/env bash\nexec "$DS_CLI_NODE" "$DS_CLI_BINARY" "$@"\n',{mode:0o755})
  const paths=execFileSync('where.exe',[shell+'.exe'],{encoding:'utf8'}).trim().split(/\r?\n/u)
  const exe=shell==='bash'?paths.find(p=>/\\Git\\(?:bin|usr\\bin)\\bash\.exe$/iu.test(p)):paths[0]
  if(!exe)throw Error('Shell is unavailable: '+shell)
  const args='--foreground-host --cwd . --permission workspace-write'
  const argv=shell==='bash'?['--noprofile','--norc','-c','dsh '+args]:['-NoLogo','-NoProfile','-Command','dsh '+args]
  const pathKey=Object.keys(env).find(k=>k.toLowerCase()==='path')??'Path'
  const systemEntry=process.env.DS_CLI_BENCH_SYSTEM_COMMAND==='1'
  const child=pty.spawn(exe,argv,{cwd,env:{...env,[pathKey]:systemEntry?env[pathKey]:shim+delimiter+env[pathKey],
    ...(systemEntry?{LOCALAPPDATA:process.env.LOCALAPPDATA}:{}),DS_CLI_NODE:process.execPath.replaceAll('\\','/'),
    DS_CLI_BINARY:binary.replaceAll('\\','/')},cols:162,rows:40,name:'xterm-256color'})
  let output='',code=null
  child.onData(s=>{output=(output+s).slice(-24000)})
  child.onExit(e=>{code=e.exitCode})
  const start=Date.now()
  let sent=false,exiting=0
  try {
    while(code===null && Date.now()-start<115000){
      const screen=stripVTControlCharacters(output)
      if(!sent && (screen.includes('workspace-write on') || screen.includes('No messages yet'))){
        sent=true;child.write(prompt+'\r')
      }
      if(!sample.finished && sample.requests && !exiting){
        const ended=await readFile(join(dir,'ended.json'),'utf8').catch(()=>undefined)
        if(ended){sample.endReason=JSON.parse(ended).reason;sample.finished=true}
      }
      if(sample.finished && !exiting){await delay(500);child.write('/exit\r');exiting=Date.now()}
      if(exiting && Date.now()-exiting>3500)break
      await delay(80)
    }
    const final=await sampleJournal(dir)
    if(final)sample.endReason=final.reason
    return {code:final?.reason==='completed'?code??1:1,answer:final?.text??sample.responseText??'',diagnostic:code===0?'':stripVTControlCharacters(output).slice(-400)}
  } finally {
    if(code===null)try{execFileSync('taskkill.exe',['/pid',String(child.pid),'/t','/f'],{stdio:'ignore'})}catch{}
  }
}
