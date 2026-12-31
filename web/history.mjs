import archive from './verified.json' with {type:'json'}
import {Address,Asset,Networks,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk'
import {quote,unit} from './math.mjs'

const native=Asset.native().contractId(Networks.TESTNET)
const cache=new Map()
export function decodeSwap(r,id,asset,hash){
 if(r.status!=='SUCCESS')throw Error('Missing confirmed transaction')
 const tx=TransactionBuilder.fromXDR(r.envelopeXdr,Networks.TESTNET)
 if(tx.hash().toString('hex')!==hash)throw Error('Transaction hash mismatch')
 const op=tx.operations[0]
 if(op?.type!=='invokeHostFunction'||op.func.switch().name!=='hostFunctionTypeInvokeContract')return null
 const call=op.func.invokeContract()
 const method=call.functionName().toString()
 const target=Address.fromScAddress(call.contractAddress()).toString()
 const batch=method==='execute'&&id==='CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5'
 if(!batch&&(method!=='swap'||target!==id))return null
 const changes=r.resultMetaXdr.value().operations()[0].changes()
 const changed=address=>changes.find(c=>{
  if(c.switch().name!=='ledgerEntryUpdated'||c.updated().data().switch().name!=='contractData')return false
  const d=c.updated().data().contractData()
  return d.val().switch().name==='scvContractInstance'&&Address.fromScAddress(d.contract()).toString()===address
 })
 const update=changed(id)
 if(!update&&batch)return null
 let trader,buy,input,minimum,output
 const args=call.args().map(v=>scValToNative(v))
 if(batch){
  const instance=changed(target)?.updated().data().contractData().val().instance()
  if(instance?.executable().wasmHash().toString('hex')!=='caa65a1c14ac00f756cccaa7dd40214da8136296ae6033269591fb195d7765d6')return null
  const round=scValToNative(instance.storage().find(p=>p.key().switch().name==='scvU32'&&p.key().u32()===0).val())
  trader=target
  buy=round.buy
  input=args[2]
  output=args[3]
  minimum=1n
  if(round.notes.length!==4||round.output_left!==output||round.input_left!==4n*round.deposit-input)throw Error('Batch totals do not match')
 }else{
  ;[trader,buy,input,minimum]=args
  output=scValToNative(r.returnValue)
 }
 const storage=update.updated().data().contractData().val().instance().storage()
 const state=scValToNative(storage.find(p=>p.key().switch().name==='scvU32'&&p.key().u32()===0).val())
 const {x,y}=state
 const xlm=buy?input:output,tokens=buy?output:input
 const beforeX=buy?x-xlm:x+xlm,beforeY=buy?y+tokens:y-tokens
 if(state.xlm!==native||state.asset!==asset||state.state!==1||input<=0n||output<minimum||
   quote(buy?beforeX:beforeY,buy?beforeY:beforeX,input)!==output)throw Error('Swap does not match pool')
 return {hash,trader,buy,xlm,tokens,x,y,time:Number(r.createdAt),ledger:r.ledger,price:x*1000000n*unit/y}
}

export function savedSwaps(id,asset){
 if(archive.id!==id||archive.asset!==asset)return []
 return archive.trades.map(t=>({...t,price:BigInt(t.price),x:BigInt(t.x),y:BigInt(t.y),xlm:BigInt(t.xlm),tokens:BigInt(t.tokens)})).reverse()
}
export function mergeTrades(latest,older){
 const all=new Map()
 for(const trade of [...latest,...older])if(!all.has(trade.hash))all.set(trade.hash,trade)
 return [...all.values()].sort((a,b)=>b.ledger-a.ledger)
}
export async function scanRange(server,id,asset,startLedger,sequence){
 const a=new Address(id).toScVal().toXDR('base64')

 let response
 try{response=await server.getEvents({startLedger,endLedger:sequence+1,filters:[{type:'contract',contractIds:[native],
  topics:[['*',a,'*','*'],['*','*',a,'*']]}],limit:1000})}
 catch(e){
  if(!/processing limit|timed out/i.test(e.message)||sequence-startLedger<500)throw e
  response={events:{length:1000},latestLedger:sequence}
 }
 const {events,latestLedger}=response
 if(latestLedger<sequence)throw Error('Ledger range not ready')
 if(events.length>=1000){
  if(sequence===startLedger)throw Error('Too many events in a single ledger')
  const mid=Math.floor((startLedger+sequence)/2)
  const left=await scanRange(server,id,asset,startLedger,mid)
  const right=await scanRange(server,id,asset,mid+1,sequence)
  return {trades:mergeTrades(right.trades,left.trades),missed:left.missed+right.missed,sequence}
 }
 const hashes=[...new Set(events.filter(e=>e.ledger<=sequence&&e.ledger>=startLedger).map(e=>e.txHash))].reverse()
 const trades=[]
 let missed=0
 for(let i=0;i<hashes.length;i+=4){
  const batch=await Promise.allSettled(hashes.slice(i,i+4).map(async hash=>{
   const key=id+asset+hash
   if(cache.has(key))return cache.get(key)
   const t=decodeSwap(await server.getTransaction(hash),id,asset,hash)
   if(cache.size>=256)cache.delete(cache.keys().next().value)
   cache.set(key,t)
   return t
  }))
  for(const r of batch)if(r.status==='rejected')missed++
  else if(r.value)trades.push(r.value)
 }
 return {trades,missed,sequence}
}
export function serialize(data){
 return JSON.stringify(data,(_,n)=>typeof n==='bigint'?String(n):n)
}
export function unpack(index,id,asset){
 if(!index||index.id!==id||index.asset!==asset)return null
 return {...index,trades:index.trades.map(t=>({...t,x:BigInt(t.x),y:BigInt(t.y),price:BigInt(t.price),xlm:BigInt(t.xlm),tokens:BigInt(t.tokens)}))}
}
export async function advance(server,index,through,checkpoint=()=>{}){
 let current=index
 while(current.through<through){
  const end=Math.min(through,current.through+2500)
  const batch=await scanRange(server,index.id,index.asset,current.through+1,end)
  if(batch.missed)throw Error('Unconfirmed event history. Retry from ledger '+(current.through+1))
  current={...current,through:end,trades:mergeTrades(batch.trades,current.trades)}
  await checkpoint(current)
 }
 return current
}
