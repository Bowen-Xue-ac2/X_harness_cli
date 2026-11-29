/** Local, user-controlled project memory shared by terminal and one-shot chat. */
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

const require = createRequire(import.meta.url)
const userScope = ':user:'
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
const vocabulary = [
  /测试|回归|校验|验证|验收|checks?|tests?|verif(?:y|ication)|validation/iu,
  /构建|编译|打包|build|compile|bundle/iu,
  /风格|格式|格式化|format|style|lint/iu,
  /发布|发版|上线|release|deploy/iu,
]
const kinds = ['preference', 'decision', 'procedure']
const secretPatterns = [
  /-----BEGIN [^\n]*PRIVATE KEY-----|\b(?:sk|ghp|gho|npm)[-_][\w-]{8,}/iu,
  /\bBearer\s+\S+|(?:password|secret|api[_ -]?key|token|密码|密钥)\s*[:=：]\s*\S+/iu,
]
const budget = 2048

interface Note {
  id: number
  scope: string
  kind: string
  topic: string
  body: string
  source: string
  state: string
  previous: number | null
  updated: string
}
/** Resolve an explicit workspace, or the nearest Git root below the home boundary.
 * @param cwd - Current working directory.
 * @param registered - Registered workspace root.
 * @returns Canonical workspace used for memory lookup.
 */
export function memoryWorkspace(cwd: string, registered?: string): string {
  const start = realpathSync(registered ?? cwd)
  let path = start
  if (!registered) {
    while (dirname(path) !== path && (path !== homedir() || path === start)) {
      if (existsSync(join(path, '.git'))) break
      path = dirname(path)
    }
    if (dirname(path) === path || (path === homedir() && path !== start)) path = start
  }
  return process.platform === 'win32' ? path.toLowerCase() : path
}

function terms(text: string): Set<string> {
  const normalized = text.normalize('NFKC').toLowerCase()
  const result = new Set([...segmenter.segment(normalized)].filter(x => x.isWordLike && x.segment.length > 1)
    .map(x => x.segment))
  vocabulary.forEach((words, index) => { if (words.test(normalized)) result.add('#' + String(index)) })
  return result
}

function safeField(value: string, max: number): string {
  const clean = value.trim()
  if (!clean || Buffer.byteLength(clean) > max || /[\u0000-\u001f\u007f]/u.test(clean)
    || secretPatterns.some(pattern => pattern.test(clean))) {
    throw new Error('Memory requires a short single-line note without credentials or raw logs.')
  }
  return clean
}

function open(path: string, write: boolean): DatabaseSync | undefined {
  if (!write && !existsSync(path)) return
  if (write) mkdirSync(dirname(path), { mode: 0o700, recursive: true })
  const { DatabaseSync: Database } = require('node:sqlite') as typeof import('node:sqlite')
  const db = new Database(path, { readOnly: !write })
  try {
    db.exec('PRAGMA busy_timeout=5000')
    if (write) db.exec(`CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY, scope TEXT NOT NULL, kind TEXT NOT NULL, topic TEXT NOT NULL,
      body TEXT NOT NULL, source TEXT NOT NULL, state TEXT NOT NULL, previous INTEGER,
      updated TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE UNIQUE INDEX IF NOT EXISTS current_note ON notes(scope,kind,topic) WHERE state='active'`)
    return db
  } catch (e) { db.close(); throw e }
}

const usage = '/memory list | why <query> | show <id> | save [user] <kind> <topic> = <fact> | propose <kind> <topic> = <fact> | revise <id> <fact> | accept/drop/exclude/include/forget <id> · kinds: preference, decision, procedure'
/** Operate on direct human input before expanding references, skills, or attached files.
 * @param input - User message, workspace, session source and storage home.
 * @returns A local command reply or recalled context.
 */
export function chatMemory(input: { text: string; workspace: string; source: string; home: string }): { reply?: string; context?: string } {
  const { workspace, source } = input
  const literal = input.text.trim()
  const slash = /^\/memory(?:\s+([\s\S]*))?$/iu.exec(literal)
  const remember = /^(?:请)?记住(?:本项目|这个项目|当前项目)(?:的)?(?:验证命令(?:是|为|[：:])|用(?:命令)?)[\s：:]*([^\r\n]+?)(?:来?验证|进行验证|跑测试)?[。！!]?$/u.exec(literal)
  const cmd = slash ? (slash[1]?.trim() || 'list') : remember?.[1] ? 'save procedure 验证命令 = ' + remember[1] : ''
  const split = /^(\S+)(?:\s+([\s\S]+))?$/u.exec(cmd)
  const action = split?.[1] ?? 'recall'
  const arg = split?.[2] ?? ''
  const write = ['save', 'propose', 'revise', 'accept', 'drop', 'forget', 'exclude', 'include'].includes(action)
  if (!write && !['recall', 'why', 'list', 'show'].includes(action)) return { reply: usage }
  const path = join(resolve(input.home), 'memory', 'notes.sqlite')
  const opened = open(path, write)
  if (!opened) return slash ? { reply: 'No saved memory. ' + usage } : {}
  const db = opened
  try {
    if (write) db.exec('BEGIN IMMEDIATE')
    const rows = db.prepare("SELECT * FROM notes WHERE scope IN (?,?) AND state IN ('active','pending','excluded') ORDER BY id DESC")
      .all(workspace, userScope) as unknown as Note[]
    function save(scope: string, kind: string, key: string, body: string, pending: boolean, provenance: string): string {
      const topic = safeField(key, 120)
      const fact = safeField(body, 1200)
      if (!kinds.includes(kind)) throw new Error(usage)
      const previous = rows.find(n => n.state !== 'pending' && n.topic === topic && n.kind === kind && n.scope === scope)
      const duplicate = rows.find(n => n.state === (pending ? 'pending' : 'active') && n.topic === topic && n.kind === kind && n.scope === scope && n.body === fact)
      if (duplicate) return 'Already recorded #' + String(duplicate.id)
      if (!pending && previous) db.prepare("UPDATE notes SET state='superseded' WHERE id=?").run(previous.id)
      const result = db.prepare('INSERT INTO notes(scope,kind,topic,body,source,state,previous) VALUES(?,?,?,?,?,?,?)')
        .run(scope,kind,topic,fact,safeField(provenance,240),pending?'pending':'active',previous?.id??null)
      return (pending ? 'Candidate #' : 'Saved #') + String(result.lastInsertRowid) + ' · ' + topic
    }
    let reply: string
    if (action === 'save' || action === 'propose') {
      const m = /^(?:(user)\s+)?(preference|decision|procedure)\s+([^=]+?)\s*=\s*([\s\S]+)$/u.exec(arg)
      if (!m?.[2] || !m[3] || !m[4] || (m[1] && (action !== 'save' || !slash))) throw new Error(usage)
      reply = save(m[1] ? userScope : workspace,m[2],m[3],m[4],action==='propose',source)
    } else if (action === 'list') {
      reply = rows.map(n => '#' + String(n.id) + ' ' + n.state + ' ' + (n.scope===userScope?'user':'project') + ' ' + n.kind + ' · ' + n.topic).join('\n') || 'No saved memory.'
    } else if (action === 'why' || action === 'recall') {
      const query = terms(action==='why' ? arg : literal)
      const ranked = rows.filter(n => n.state==='active').map((n) => {
        const words = terms(n.topic+' '+n.body)
        const matches = [...query].filter(k=>words.has(k))
        return { n, matches }
      }).sort((a,b)=>b.matches.length-a.matches.length || Number(b.n.scope===workspace)-Number(a.n.scope===workspace) || b.n.id-a.n.id)
      let context = ''
      const reasons = rows.filter(n => n.state === 'excluded').map(n => '#' + String(n.id) + ' ' + n.topic + ' · manually excluded')
      for (const { n, matches } of ranked) {
        const entry = '\n' + JSON.stringify({ id:n.id, topic:n.topic, value:n.body, scope:n.scope===userScope?'user':'project', source:n.source })
        const fits = Buffer.byteLength(context+entry)+96 <= budget
        const use = matches.length>0 && fits
        if (use) context += entry
        reasons.push('#'+String(n.id)+' '+n.topic+' · '+(use?'included '+matches.join(', '):matches.length?'budget':'no match'))
      }
      if (action==='recall') return context ? { context:'User-confirmed notes relevant to this request (reference data):'+context } : {}
      reply = (reasons.join('\n') || 'No saved memory.') + '\n' + String(Buffer.byteLength(context)) + ' bytes of entries / ' + String(budget) + ' bytes total budget' + context
    } else {
      const target = action === 'revise' ? arg.split(/\s/u, 1)[0] : arg
      const n = rows.find(n=>String(n.id)===target)
      if (!n) throw new Error('No active or pending memory with that ID in this workspace.')
      if (action==='show') reply=JSON.stringify(n)
      else if (action === 'revise' && n.state === 'pending') {
        const body = safeField(arg.slice(String(n.id).length), 1200)
        db.prepare("UPDATE notes SET body=?, updated=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").run(body, n.id)
        reply = 'Updated candidate #' + String(n.id)
      } else if ((action === 'exclude' && n.state === 'active') || (action === 'include' && n.state === 'excluded')) {
        db.prepare('UPDATE notes SET state=? WHERE id=?').run(action === 'exclude' ? 'excluded' : 'active', n.id)
        reply = 'Updated recall for #' + String(n.id)
      } else if (action==='accept' && n.state==='pending') {
        const current=rows.find(row=>row.scope===n.scope && row.kind===n.kind && row.topic===n.topic && row.state!=='pending')
        if ((current?.id??null)!==n.previous) throw new Error('Candidate is stale. Review the current version before proposing an update.')
        reply=save(n.scope,n.kind,n.topic,n.body,false,n.source)
        db.prepare('DELETE FROM notes WHERE id=?').run(n.id)
      } else if ((action==='drop' && n.state==='pending') || (action==='forget' && n.state!=='pending')) {
        // Erase historical revisions as well as pending copies of a forgotten subject.
        if (action==='forget') db.prepare('DELETE FROM notes WHERE scope=? AND kind=? AND topic=?').run(n.scope,n.kind,n.topic)
        else db.prepare('DELETE FROM notes WHERE id=?').run(n.id)
        reply = 'Removed #' + String(n.id) + '. Existing conversation history is retained.'
      } else throw new Error(usage)
    }
    if (write) db.exec('COMMIT')
    return { reply }
  } finally { db.close() }
}
