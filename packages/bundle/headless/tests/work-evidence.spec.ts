import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { chatMemory } from '../src/chat-memory.ts'
import { WorkEvidence } from '../src/work-evidence.ts'

it('attributes verification to its actual process, withholds unobserved success and proposes a reviewable candidate', () => {
  const receipt = new WorkEvidence()
  let seq = 0
  const emit = (type: string, data: object) => {
    receipt.observe({ type, seq: ++seq, data: { turn: 1, step: 1, ...data } })
  }
  const run = (id: string, command: string, exit?: number) => {
    emit('tool/call', { callId: id, name: 'pwsh', arguments: JSON.stringify({ command }) })
    emit('tool/result', { message: { toolCallId: id, isError: false, content: [{ type: 'text', text: 'All tests passed' }] },
      ...(exit === undefined ? {} : { meta: { processExit: { code: exit, aborted: false, timedOut: false } } }) })
  }
  expect(receipt.report().verification).toBe('not-run')
  run('a','node verify.test.cjs',1)
  expect(receipt.report().verification).toBe('failed')
  run('b','node verify.test.cjs',0)
  run('c','node adjacent.test.cjs',0)
  emit('turn/end',{ reason:{ kind:'completed' } })
  expect(receipt.report().verification).toBe('passed')
  const home = mkdtempSync(join(tmpdir(),'verified-memory-'))
  const say = (text: string) => chatMemory({ text, workspace: 'project', home, source:'user' })
  try {
    receipt.propose('project',home,'session-work')
    receipt.propose('project',home,'session-work')
    expect(say('/memory list').reply?.match(/pending/g)).toHaveLength(2)
    expect(say('how to run tests').context).toBeUndefined()
    expect(say('/memory show 1').reply).toContain('session-work#4')
    say('/memory revise 1 node regression.test.cjs')
    say('/memory accept 1')
    say('/memory drop 2')
    expect(say('verification').context).toContain('node regression.test.cjs')
    say('/memory exclude 3')
    expect(say('/memory why verification').reply).toContain('manually excluded')
    expect(say('verification').context).toBeUndefined()
    say('/memory include 3')
    expect(say('verification').context).toContain('regression')
  } finally { rmSync(home,{ recursive:true, force:true }) }
  emit('tool/call',{ callId:'edit-1',name:'edit',arguments:{ file_path:'sum.cjs' } })
  emit('tool/result',{ message:{ toolCallId:'edit-1',isError:false,content:[] } })
  expect(receipt.report().verification).toBe('unverified')
  emit('turn/start',{})
  run('d','node verify.test.cjs')
  expect(receipt.report().verification).toBe('unverified')
})
