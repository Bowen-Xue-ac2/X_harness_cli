/** Read only the disposable sample's persisted root conversation; use the same Zstd frame scanner as the backend. */
import { readdir,readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { scanZstdFrames } from '../../../../packages/session/session-persistence-jsonl/lib/types/zstd.js'

export async function sampleJournal(sampleDir) {
  const root=join(sampleDir,'dsh','ds-cli-host-0.2','sessions')
  const files=await readdir(root,{recursive:true}).catch(()=>[])
  for(const file of files.filter(path=>path.endsWith('session.v4.jsonl.zstd'))){
    const bytes=await readFile(join(root,file))
    const events=scanZstdFrames(bytes).frames.flatMap(frame=>zstdDecompressSync(bytes.subarray(frame.start,frame.end))
      .toString('utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)))
    if(events[0]?.parentSession)continue
    const last=events.findLast(e=>e.type==='turn/end')
    if(!last)continue
    const messages=events.filter(e=>e.type==='assistant/message' && last.data.turn===e.data.turn)
    const lastMessage=messages.findLast(e=>e.data.message.content.some(b=>b.type==='text' && b.text?.trim()))
    const text=lastMessage?.data.message.content.filter(b=>b.type==='text').map(b=>b.text).join('') ?? ''
    return {reason:last.data.reason?.kind, text, modelSteps:messages.length}
  }
}
