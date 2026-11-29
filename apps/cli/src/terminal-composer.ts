/** Read the active Host conversation's completion directories. @module @deepseek-ai/dsh/terminal-composer */
import { resolve } from 'node:path'
import type { CliCompletionItem, TriggerMatch } from '@deepseek-ai/dsh-cli-ui'
import { listTerminalConnectors } from './terminal-connectors.ts'
import { requireHostResult, type TerminalHost } from './terminal-host.ts'
import type { TerminalMcpResources } from './terminal-mcp-resources.ts'
import { terminalPluginCatalog } from './terminal-plugin-catalog.ts'
import type { TerminalActiveSession } from './terminal-start.ts'
import { terminalShortcuts } from './terminal-commands.ts'

/**
 * Bind a selected item to its current working context.
 * @param session - ordinary session and confirmed directory.
 * @returns the scope which must still match when the selection is submitted.
 */
export function terminalComposerScope(session: TerminalActiveSession): string {
  return JSON.stringify([session.sessionId, session.cwd, session.agentPreset])
}

/**
 * Confirm that chosen files and sessions still exist in the receiving context.
 * @param host - authenticated Host.
 * @param session - Session and active directory that will receive these references.
 * @param selections - claims retained by the composer.
 * @param signal - submission lifetime.
 */
export async function validateTerminalReferences(
  host: TerminalHost, session: TerminalActiveSession, selections: readonly CliCompletionItem[], signal: AbortSignal,
): Promise<void> {
  const { sessionId, cwd } = session
  await Promise.all(selections.map(async (item) => {
    let exists: boolean
    if (item.kind === 'file') {
      const path = resolve(cwd, item.id)
      const result = item.pathKind === 'directory'
        ? await host.remote.workspaceFiles.list(sessionId, path, signal)
        : await host.remote.workspaceFiles.stat(sessionId, path, signal)
      signal.throwIfAborted()
      if (!result.ok && !result.error.code.startsWith('workspace-file/')) requireHostResult(result)
      exists = result.ok
    } else if (item.kind === 'session') {
      const sessions = requireHostResult(await host.remote.sessionReferenceResolver.candidates(sessionId, item.id, signal))
      exists = sessions.some(session => session.sessionId === item.id)
    } else {
      return
    }
    if (!exists) throw new Error(`Reference is unavailable in this session: ${item.label}`)
  }))
}

function fits(name: string, query: string): boolean {
  const text = name.toLowerCase()
  let at = 0
  for (const part of query.toLowerCase()) {
    const next = text.indexOf(part, at)
    if (next < 0) return false
    at = next + 1
  }
  return true
}

/** @param match - active trigger. @param scope - receiving context. @returns immediately available commands. */
export function initialTerminalCompletions(match: TriggerMatch, scope: string): readonly CliCompletionItem[] {
  if (match.trigger !== '/') return []
  return terminalShortcuts(match.query).map(([name, detail]) => ({
    id: name, kind: 'command', label: '/' + name, insert: '/' + name, detail, scope,
  }))
}

function uniqueChoices(rows: readonly CliCompletionItem[]): CliCompletionItem[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    const key = JSON.stringify([row.kind, row.id])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Look up symbols in the receiving session without running the selected item.
 * @param host - attached Host.
 * @param session - receiving workspace and Agent.
 * @param match - token under the cursor.
 * @param resources - discoveries from native MCP tools.
 * @param signal - menu lifetime.
 * @returns candidates bound to their originating scope.
 */
export async function terminalCompletions(
  host: TerminalHost, session: TerminalActiveSession, match: TriggerMatch,
  resources: TerminalMcpResources, signal: AbortSignal,
): Promise<readonly CliCompletionItem[]> {
  const scope = terminalComposerScope(session)
  const lifetime = AbortSignal.any([host.signal, signal])
  const sessionId = session.sessionId
  if (match.trigger === '/') return initialTerminalCompletions(match, scope)
  if (match.trigger === '$') {
    const qualified = match.query.startsWith('connector:')
    const query = qualified ? match.query.slice(10) : match.query
    const [skills, servers] = await Promise.all([
      qualified ? [] : host.remote.skills.list({ sessionId }, lifetime).then(result => requireHostResult(result).skills),
      listTerminalConnectors(host, sessionId, lifetime),
    ])
    const split = query.indexOf('/')
    if (split >= 0) {
      const server = servers.find(row => row.id === query.slice(0, split))
      const needle = query.slice(split + 1)
      return server === undefined ? [] : uniqueChoices(resources.list(sessionId, server)
        .filter(row => fits(row.name, needle) || fits(row.uri, needle))
        .map(row => ({
          id: JSON.stringify([server.id, row.uri]), kind: 'connector', label: row.name, scope,
          insert: '$connector:' + server.id + '/' + encodeURIComponent(row.uri), detail: 'MCP resource',
          connectionGeneration: server.generation, connectorResource: { server: server.id, uri: row.uri },
        })))
    }
    const skillNames = new Set(skills.map(row => row.name))
    const choices: CliCompletionItem[] = [
      ...skills.filter(row => fits(row.name, query)).map(row => ({
        id: row.name, kind: 'skill' as const, label: '$' + row.name, insert: '$' + row.name, scope,
        detail: row.description, ...(row.path ? { sourceIdentity: row.path } : {}),
      })),
      ...servers.filter(row => fits(row.id, query)).map((row) => {
        const insert = (qualified || skillNames.has(row.id) ? '$connector:' : '$') + row.id
        return { id: row.id, kind: 'connector' as const, label: insert, insert, scope,
          detail: 'MCP connector · ' + (row.origin === 'host' ? 'Host' : 'Agent'), connectionGeneration: row.generation }
      }),
    ]
    return uniqueChoices(choices).sort((a, b) => Number(b.id.startsWith(query)) - Number(a.id.startsWith(query)))
  }
  const category = /^(file|session|plugin|agent):/iu.exec(match.query)?.[1]?.toLowerCase()
  const query = category ? match.query.slice(category.length + 1) : match.query
  // Saved drafts may still use the explicit new-session preset gesture.
  if (category === 'agent') {
    return uniqueChoices(requireHostResult(await host.remote.agentPresets.list()).presets
      .filter(row => fits(row.id, query) || fits(row.name ?? '', query)).map(row => ({
        id: row.id, kind: 'agent', label: row.name ?? row.id, insert: '@agent:' + row.id, scope,
        detail: row.broken ?? 'New session with this Agent', disabled: row.broken !== undefined,
      })))
  }
  const [plugins, files, references] = await Promise.all([
    !category || category === 'plugin' ? terminalPluginCatalog(host, sessionId, lifetime) : [],
    !category || category === 'file' ? host.remote.fileReferences.list(sessionId, query, lifetime)
      .then(requireHostResult) : [],
    !category || category === 'session' ? host.remote.sessionReferenceResolver.candidates(sessionId, query, lifetime)
      .then(requireHostResult) : [],
  ])
  const pluginItems: CliCompletionItem[] = plugins.filter(row => fits(row.id, query)).map(row => ({
    id: row.id, kind: 'plugin', label: row.id, insert: '@plugin:' + row.id, scope,
    sourceIdentity: row.identity, detail: 'Plugin',
  }))
  return uniqueChoices([
    ...pluginItems,
    ...files.map(row => ({
      id: row.path, kind: 'file' as const, label: row.path, scope, pathKind: row.kind,
      insert: '@' + (/\s|"/u.test(row.path) ? JSON.stringify(row.path) : row.path),
      detail: row.kind === 'directory' ? 'Directory' : 'File',
    })),
    ...references.filter(row => row.sessionId !== sessionId).map(row => ({
      id: row.sessionId, kind: 'session' as const, label: row.displayTitle ?? row.label,
      insert: row.mention, detail: 'Session', scope,
    })),
  ])
}
