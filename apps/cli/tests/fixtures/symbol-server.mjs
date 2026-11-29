/** Minimal LSP transport around the installed TypeScript language service for a disposable project. */
import ts from 'typescript'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
let pending = Buffer.alloc(0)
function locate(method, params) {
  const file = fileURLToPath(params.textDocument.uri)
  const root = dirname(file)
  const host = { ...ts.sys, getCompilationSettings: () => ({ moduleResolution: ts.ModuleResolutionKind.Node10 }),
    getScriptFileNames: () => readdirSync(root).filter(x => x.endsWith('.ts')).map(x => join(root,x)),
    getScriptVersion: () => '1', getCurrentDirectory: () => root,
    getScriptSnapshot: p => ts.sys.fileExists(p) ? ts.ScriptSnapshot.fromString(readFileSync(p,'utf8')) : undefined,
    getDefaultLibFileName: ts.getDefaultLibFilePath }
  const service = ts.createLanguageService(host)
  try {
    const source = service.getProgram().getSourceFile(file)
    const pos = source.getPositionOfLineAndCharacter(params.position.line,params.position.character)
    const hits = method.endsWith('/definition') ? service.getDefinitionAtPosition(file,pos) : service.getReferencesAtPosition(file,pos)
    return (hits ?? []).map(hit => {
      const s=service.getProgram().getSourceFile(hit.fileName)
      return {uri:pathToFileURL(hit.fileName).href,range:{start:s.getLineAndCharacterOfPosition(hit.textSpan.start),
        end:s.getLineAndCharacterOfPosition(hit.textSpan.start+hit.textSpan.length)}}
    })
  } finally {service.dispose()}
}
process.stdin.on('data', chunk => {
  pending=Buffer.concat([pending,chunk])
  for (;;) {
    const index=pending.indexOf('\r\n\r\n')
    if(index<0) return
    const length=Number(/content-length:\s*(\d+)/i.exec(pending.subarray(0,index).toString())?.[1])
    if(pending.length<index+4+length)return
    const m=JSON.parse(pending.subarray(index+4,index+4+length).toString())
    pending=pending.subarray(index+4+length)
    if(m.method==='exit'){process.exit(0)}
    if(m.id===undefined)continue
    const result=m.method==='initialize'?{capabilities:{positionEncoding:'utf-16',textDocumentSync:1,definitionProvider:true,referencesProvider:true}}
      : /^textDocument\/(?:definition|references)$/.test(m.method)?locate(m.method,m.params):null
    const data=Buffer.from(JSON.stringify({jsonrpc:'2.0',id:m.id,result}))
    process.stdout.write('Content-Length: '+data.length+'\r\n\r\n')
    process.stdout.write(data)
  }
})
