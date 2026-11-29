import { it, expect } from 'vitest'
import { matchToolSchemas } from '../src/tool-search.ts'

it('uses aliases, parameter descriptions and stable full names in a five-operation catalog',()=>{
  const def=(name:string,description:string,parameter:string)=>({ name,description,parameters:{ properties:{ value:{ type:'string',description:parameter } } } })
  const operations=[
    def('mcp__ops__ticket_status','Read the ticket state','number'),
    def('mcp__desk__ticket_status','Read the ticket state','number'),
    def('mcp__ops__ticket_owner','Look up the assignee','number'),
    def('mcp__ops__message','Send a notification','channel_slug'),
    def('mcp__ops__file','Read a file','path'),
  ]
  expect(matchToolSchemas('mcp__ops__ticket_status',operations)[0]?.name).toBe(operations[0]!.name)
  expect(matchToolSchemas('工单状态',operations).slice(0,2).map(s=>s.name).sort()).toEqual(operations.slice(0,2).map(s=>s.name).sort())
  expect(matchToolSchemas('负责人',operations)[0]?.name).toBe('mcp__ops__ticket_owner')
  expect(matchToolSchemas('channel_slug',operations)[0]?.name).toBe('mcp__ops__message')
  expect(matchToolSchemas('紫水晶',operations)).toEqual([])
})
