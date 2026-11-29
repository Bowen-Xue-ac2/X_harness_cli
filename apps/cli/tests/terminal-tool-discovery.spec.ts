import { expect,it } from 'vitest'
import { prepareConnectorPrompt } from '../src/terminal-connectors.ts'
import type { TerminalHost } from '../src/terminal-host.ts'
import { TerminalMcpResources } from '../src/terminal-mcp-resources.ts'

it('provides a scoped shortlist to a terminal Host with a large native MCP catalog',async()=>{
  const signal=new AbortController().signal
  const descriptions=Array.from({ length:100 },(_,i)=>({
    name:i===42?'mcp__tracker__ticket_status':'mcp__tracker__field_'+String(i),
    description:i===42?'Read ticket state by number':'Other data',keywords:i===42?'issue number':'',
  }))
  const row={ id:'tracker',generation:3,origin:'host',tools:descriptions.map(d=>d.name),resources:false,descriptions }
  const host={ signal,remote:{ terminalConnectors:{ list:async()=>({ ok:true,value:[row] }) } } } as unknown as TerminalHost
  const selected={ kind:'connector' as const,id:'tracker',label:'tracker',scope:'s',insert:'$connector:tracker',connectionGeneration:3 }
  const message='$connector:tracker 查工单状态'
  const answer=await prepareConnectorPrompt(host,'session',message,[selected],new TerminalMcpResources(),signal)
  expect(answer).toContain('mcp__tracker__ticket_status')
  expect(answer).not.toContain('mcp__tracker__field_')
  row.generation++
  await expect(prepareConnectorPrompt(host,'session',message,[selected],new TerminalMcpResources(),signal)).rejects.toThrow('changed')
})
