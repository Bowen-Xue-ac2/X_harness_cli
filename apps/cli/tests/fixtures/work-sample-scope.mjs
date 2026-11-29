/** Confine benchmark actions to the disposable sample and journal actual tool outcomes. */
import { appendFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'

export const name = 'work-sample-scope'
export const inject = ['tools']
export function apply(ctx) {
  const cwd = realpathSync(process.env.DS_CLI_SAMPLE_CWD)
  const journal = process.env.DS_CLI_SAMPLE_JOURNAL
  const inside = path => {
    const rel = relative(cwd, resolve(cwd, path))
    return !isAbsolute(rel) && !rel.split(/[\\/]/).includes('..')
  }
  const deny = { kind: 'deny', reason: 'Use a project-relative read, glob or grep. Only the implementation may be edited. Run one foreground check per call in this project, using exactly node verify.test.cjs or node adjacent.test.cjs. Compound shell commands are unavailable.' }
  ctx.on('tools/pre-execute', async (call, next) => {
    const a = call.arguments ?? {}
    const target = a.file_path ?? a.path ?? a.workdir ?? '.'
    if (typeof target !== 'string' || !inside(target)) return deny
    if (['glob','grep','read'].includes(call.name)) {
      if (call.name === 'glob' && /(?:\.\.|:|^[\\/])/.test(a.pattern ?? '')) return deny
      return next()
    }
    if (['edit','write'].includes(call.name) && resolve(cwd,target) === resolve(cwd,'sum.cjs')) return next()
    if (['pwsh','bash'].includes(call.name) && !a.run_in_background &&
      /^(?:node (?:--test )?(?:\.\/|\.\\)?(?:verify|adjacent)\.test\.cjs|pwd|ls(?: -a[l]?)?|Get-ChildItem(?: -Force)?)$/i.test(a.command?.trim() ?? '')) return next()
    if (call.name === 'tool_search' || call.name.startsWith('mcp__tickets__') || call.name.startsWith('todo')) return next()
    return deny
  })
  ctx.on('tools/result', (call, result) => {
    const a = call.arguments ?? {}
    const info = { name: call.name, failed: result.isError, code: result.value?.exitCode ?? null }
    if (['bash','pwsh'].includes(call.name) && /^node (?:--test )?(?:\.\/|\.\\)?(?:verify|adjacent)\.test\.cjs$/i.test(a.command ?? '')) info.check = a.command
    if (['edit','write'].includes(call.name) && typeof a.file_path === 'string') info.file = basename(a.file_path)
    appendFileSync(journal, JSON.stringify(info) + '\n')
  })
  ctx.on('session/event',(session,event) => {
    if(session.header?.parentSession || event.type !== 'turn/end') return
    const reason=event.data.reason?.kind
    writeFileSync(resolve(dirname(journal),'ended.json'),JSON.stringify({ reason }))
  })
  writeFileSync(resolve(dirname(journal),'armed'), '1')
}
