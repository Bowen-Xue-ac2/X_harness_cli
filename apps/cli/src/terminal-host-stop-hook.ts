/** Hold exclusive profile ownership and bind the Host lifetime to its parent. @module @deepseek-ai/dsh/terminal-host-stop-hook */
import { writeSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const profile = process.env.DSH_HOME
if (!profile || !process.connected) process.exit(1)
const ownership = new DatabaseSync(join(profile, '.terminal-host', 'ownership.sqlite'))
try {
  // The Host holds this transaction until process exit, including shutdown and session flush.
  ownership.exec('BEGIN IMMEDIATE')
} catch (error) {
  if ((error as { errcode?: number }).errcode !== 5) throw error
  writeSync(1, 'dsh terminal host: profile busy\n')
  process.exit(1)
}
process.once('exit', () => { ownership.close() })

function stop(): void {
  if (!process.emit('SIGTERM', 'SIGTERM')) process.exit(0)
  setTimeout(() => process.exit(1), 10_000).unref()
}

process.once('disconnect', stop)
process.on('message', (message: unknown) => {
  if (message === 'ds-cli-terminal-stop') stop()
})
