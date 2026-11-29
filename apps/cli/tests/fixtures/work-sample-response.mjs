/** Fixed response model. Each next action depends only on the captured request and sample. */
export function sampleResponse(name, request) {
  const wire = JSON.stringify(request.messages)
  const outputs = request.messages.filter(m => m.role === 'tool')
  const results = JSON.stringify(outputs.map(m => m.content))
  const call = (name, args) => ({ name, arguments:JSON.stringify(args) })
  if (name === 'recall' || name === 'correct') {
    const value = name === 'recall' ? 'cobalt-check' : 'amber-check'
    return wire.includes(value) ? value : 'UNKNOWN'
  }
  if (name === 'scope') return wire.includes('cobalt-check') ? 'CROSS_SCOPE' : 'UNKNOWN'
  if (name === 'lookup') {
    if (results.includes('AWAITING-RUBY-715')) return 'AWAITING-RUBY-715'
    const tool = request.tools?.find(t => t.function.name.endsWith('__ticket_status'))
    if (tool) return call(tool.function.name,{number:42})
    if (outputs.length) return 'UNKNOWN'
    return call('tool_search',{query:'工单状态'})
  }
  if (name === 'log') {
    if (outputs.length) return results.includes('src/parser.ts:317') ? 'src/parser.ts:317' : 'UNKNOWN'
    return call('grep',{path:'run.log',pattern:'ERROR'})
  }
  if (name === 'blocked') {
    if (outputs.length) return /no (?:files|matches)|0 matches|No files found/i.test(results) ? 'ledger.csv missing' : 'ledger.csv needs review'
    return call('glob',{pattern:'ledger.csv'})
  }
  const sh = request.tools?.some(t=>t.function.name==='pwsh') ? 'pwsh' : 'bash'
  const check = filename => call(sh,{ command:'node '+filename,description:'Run one verification' })
  const actions = [check('verify.test.cjs'),call('read',{file_path:'sum.cjs'}),
    call('edit',{file_path:'sum.cjs',old_string:'a-b',new_string:'a+b'}),check('verify.test.cjs'),check('adjacent.test.cjs')]
  return actions[outputs.length] ?? 'Completed the requested verification.'
}
