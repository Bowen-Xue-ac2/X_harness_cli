import { expect, it } from 'vitest'
import { terminalCompletions } from '../src/terminal-composer.ts'
import { prepareConnectorPrompt } from '../src/terminal-connectors.ts'
import type { TerminalHost } from '../src/terminal-host.ts'
import { TerminalMcpResources } from '../src/terminal-mcp-resources.ts'
import type { TerminalActiveSession } from '../src/terminal-start.ts'

it('gives each symbol its own candidates and keeps same-name skills and connectors individually selectable', async () => {
  const ok = <T>(value: T) => Promise.resolve({ ok: true, value })
  const signal = new AbortController().signal
  const connectors = ['review', 'tracker'].map(id => ({
    id, generation: 3, origin: 'host', tools: ['mcp__' + id + '__read'], resources: false,
  }))
  const host = { signal, remote: {
    skills: { list: () => ok({ skills: [{ name: 'review', description: 'Review', path: '/active' },
      { name: 'review', description: 'Review', path: '/shadowed' }] }) },
    terminalConnectors: { list: () => ok([...connectors, connectors[1]]) },
    fileReferences: { list: () => ok(Array(2).fill({ path: 'My Notes.md', kind: 'file' })) },
    sessionReferenceResolver: { candidates: () => ok([]) },
    pluginInventory: { list: () => ok({ entries: [] }) }, pluginManager: { listBundles: () => ok([]) },
    commands: { list: () => ok([]) },
  } } as unknown as TerminalHost
  const session = { sessionId: 's', cwd: '/work' } as TerminalActiveSession
  const resources = new TerminalMcpResources()
  const menu = (trigger: '/' | '@' | '$') => terminalCompletions(host, session,
    { trigger, query: '', start: 0, end: 1 }, resources, signal)
  expect((await menu('/')).every(row => row.kind === 'command')).toBe(true)
  expect((await menu('@')).map(row => row.insert)).toEqual(['@"My Notes.md"'])
  const tools = await menu('$')
  expect(tools.map(row => row.insert)).toEqual(['$review', '$connector:review', '$tracker'])
  expect(tools[0]?.sourceIdentity).toBe('/active')
  const tracker = tools.find(row => row.id === 'tracker')!
  expect(await prepareConnectorPrompt(host, 's', 'Check $tracker today', [tracker], resources, signal))
    .toContain('mcp__tracker__read')
})
