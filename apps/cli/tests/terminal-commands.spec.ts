import { expect, it } from 'vitest'
import { resolveTerminalSubmission, terminalShortcuts } from '../src/terminal-commands.ts'

const catalog = {
  skills: [{ name: 'review', description: 'Review a change' }],
  commands: [{ name: 'review', acceptsAttachments: false }],
}

it('routes an explicitly selected skill ahead of a same-name command', () => {
  expect(resolveTerminalSubmission({
    text: '/review updates', sessionId: 'current', skill: { name: 'review', sessionId: 'current' },
  }, catalog)).toEqual({ kind: 'prompt', text: '/review updates' })
  expect(resolveTerminalSubmission({ text: '/review updates', sessionId: 'current' }, catalog))
    .toEqual({ kind: 'host-command', command: catalog.commands[0], text: '/review updates' })
})

it('rejects a same-name skill whose selected source changed while drafting', () => {
  const skill = { name: 'review', sessionId: 'current', sourceIdentity: 'a/SKILL.md' }
  const input = { text: '$review change', sessionId: 'current', skill }
  const current = (path: string) => ({ ...catalog, skills: [{ ...catalog.skills[0]!, path }] })
  expect(resolveTerminalSubmission(input, current('a/SKILL.md')).kind).toBe('prompt')
  expect(() => resolveTerminalSubmission(input, current('b/SKILL.md'))).toThrow('Pick it again')
})

it('supports an exact skill alias and preserves other dollar expressions', () => {
  expect(resolveTerminalSubmission({ text: '$review updates', sessionId: 'current' }, catalog))
    .toEqual({ kind: 'prompt', text: '/review updates' })
  for (const text of ['echo $HOME', '$5', '$missing', 'read /tmp/file']) {
    expect(resolveTerminalSubmission({ text, sessionId: 'current' }, catalog)).toEqual({ kind: 'prompt', text })
  }
})

it('requires repicking after a session switch or a removed skill', () => {
  const selected = { text: '/review updates', sessionId: 'current', skill: { name: 'review', sessionId: 'before' } }
  expect(() => resolveTerminalSubmission(selected, catalog)).toThrow('selected Skill')
  expect(() => resolveTerminalSubmission({ ...selected, skill: { name: 'review', sessionId: 'current' } }, {
    ...catalog, skills: [],
  })).toThrow('selected Skill')
})

it('loads multiple selected skills inside a draft and leaves shell variables untouched', () => {
  const skills = [...catalog.skills, { name: 'tests', description: 'Run tests' }]
  expect(resolveTerminalSubmission({ text: 'Use $review and $tests with $HOME', sessionId: 'current',
    selectedSkills: skills.map(row => ({ name: row.name, sessionId: 'current' })) }, { ...catalog, skills }))
    .toEqual({ kind: 'prompt', text: 'Use /review and /tests with $HOME' })
})

it('shows a single command for aliases in completion', () => {
  expect(terminalShortcuts('se').map(([name]) => name)).toEqual(['session'])
  expect(terminalShortcuts('connectors').map(([name]) => name)).toEqual(['mcp'])
})
