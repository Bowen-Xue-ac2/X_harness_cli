import { createInterface } from 'node:readline'
const tools=Array.from({length:100},(_,index)=>({
  name:index===42?'ticket_status':index<5?'ticket_'+['owner','title','labels','due','notes'][index]:'sample_'+index,
  description:index===42?'Read a ticket state by issue number. 工单状态、事项进度。':'Read a separate fixture field.',
  inputSchema:{type:'object',properties:{number:{type:'integer',description:'Issue number 工单编号'}},required:['number']},
}))
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const {id,method,params}=JSON.parse(line)
  if(id===undefined)continue
  let result={}
  if(method==='initialize')result={protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'ticket-ledger',version:'1.0.0'}}
  if(method==='tools/list')result={tools}
  if(method==='tools/call'){
    const found=params.name==='ticket_status'&&params.arguments?.number===42
    result={isError:!found,content:[{type:'text',text:found?'AWAITING-RUBY-715':'No matching entry in this field.'}]}
  }
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n')
}
