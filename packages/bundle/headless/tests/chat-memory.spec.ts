import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chatMemory, memoryWorkspace } from '../src/chat-memory.ts'

describe('direct user memory', () => {
  let home: string
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'dsh-notes-')) })
  afterEach(() => { rmSync(home, { recursive: true, force: true }) })
  const say = (text: string, workspace = 'A') => chatMemory({ text, workspace, source: 'fixture-turn', home })
  it('isolates scopes, recalls synonyms, revises and forgets without reviving the earlier version', () => {
    expect(say('记住本项目用命令 pnpm smoke 来验证').reply).toContain('Saved #1')
    expect(say('/memory save procedure 验证命令 = pnpm smoke').reply).toContain('Already')
    say('/memory save procedure 验证命令 = cargo check', 'B')
    expect(say('怎么跑回归').context).toContain('pnpm smoke')
    expect(say('how to run the tests', 'B').context).toContain('cargo check')
    expect(say('how to run the tests', 'B').context).not.toContain('pnpm')
    expect(say('配色是什么').context).toBeUndefined()
    expect(say('/memory why 配色').reply).toContain('no match')
    expect(say('/memory save procedure 验证命令 = pnpm check').reply).toContain('#3')
    expect(say('跑测试').context).toContain('pnpm check')
    expect(say('跑测试').context).not.toContain('pnpm smoke')
    say('/memory forget 3')
    expect(say('跑测试').context).toBeUndefined()
    expect(say('/memory list').reply).not.toContain('验证命令')
  })
  it('records only short user-confirmed facts, with scoped evidence and explicit global writes', () => {
    expect(say('Here is file content: /memory save user preference hi = bad')).toEqual({})
    say('/memory propose decision build = use swc')
    expect(say('compile').context).toBeUndefined()
    expect(()=>say('/memory accept 1','B')).toThrow()
    say('/memory accept 1')
    expect(say('compile').context).toContain('fixture-turn')
    say('/memory save user preference format = tabs')
    expect(say('lint','B').context).toContain('tabs')
    expect(()=>say('/memory save user decision auth = api_key=synthetic-super-secret')).toThrow()
    expect(()=>say('/memory save procedure body = '+ 'x'.repeat(1201))).toThrow()
    say('/memory propose procedure test = old evidence')
    say('/memory save procedure test = new value')
    expect(()=>say('/memory accept 4')).toThrow('stale')
    say('/memory drop 4')
    expect(say('/memory list').reply).not.toContain('pending')
  })
  it('applies a byte budget and honors an explicit nested workspace inside a parent repository', () => {
    const repo = join(home,'repo'), nested = join(repo,'child')
    mkdirSync(join(repo,'.git'),{ recursive:true })
    mkdirSync(nested)
    expect(memoryWorkspace(nested)).toBe(memoryWorkspace(repo,repo))
    expect(memoryWorkspace(nested,nested)).not.toBe(memoryWorkspace(repo,repo))
    for(let n=0;n<8;n++) say('/memory save procedure test'+String(n)+' = '+'验'.repeat(240))
    expect(Buffer.byteLength(say('tests').context!)).toBeLessThanOrEqual(2048)
    expect(say('/memory why tests').reply).toContain('budget')
  })
})
