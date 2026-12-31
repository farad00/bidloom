import {Address,Asset,Contract,Networks,TransactionBuilder,Keypair,hash,rpc,scValToNative} from '@stellar/stellar-sdk'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {ledgerRead} from '../web/ledger.mjs'
import {auctionClient} from './auction-client.mjs'
const dir='privacy/target/'
const {sale,token,bidders,tx,close,expiry,start}=JSON.parse(readFileSync(dir+'live-claims.json'))
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:35000})
server.httpClient.defaults.adapter='fetch'
const xlm=Asset.native().contractId(Networks.TESTNET)
async function read(fn){
 for(let i=0;;i++)try{return await fn()}catch(e){
  if(i===3)throw Error(e.message)
 }
}
assert.equal((await read(()=>server.getNetwork())).passphrase,Networks.TESTNET)
const code=await read(()=>server.getContractWasmByContractId(sale))
const tokenCode=await read(()=>server.getContractWasmByContractId(token))
assert.equal(hash(code).toString('hex'),'2c9429f2f33f239a04f3cb2140b23b0d87ddbae2a1212b977ec54043c6245ca9')
assert.equal(hash(tokenCode).toString('hex'),'86b49a87e24b4457e605971bcaef780c6d70bd7c6ffb2f5748fd43d94e123d21')
const client=await auctionClient(code,sale)
const [batch,...claims]=JSON.parse(readFileSync(dir+sale+'.json')).packets.map(p=>Buffer.from(p,'base64'))
const {entries}=await read(()=>server.getLedgerEntries(new Contract(sale).getFootprint()))
const get=i=>scValToNative(entries[0].val.contractData().val().instance().storage().find(p=>p.key().u32()===i).val())
const round=get(0),bond=get(1),vault=get(2)
assert.deepEqual(round.bidders,bidders)
assert.equal(round.close,BigInt(close))
assert.equal(round.expiry,BigInt(expiry))
assert.equal(vault.token,token)
assert.equal(vault.sponsor,bidders[0])
assert(vault.funded)
assert.equal(bond.asset,xlm)
assert.equal(bond.amount,1000000000n)
assert.deepEqual(round.bids,[batch.subarray(1216,1248),batch.subarray(1248,1280)])
const receipts={},fees=[0n,0n],withdrawn=[0n,0n],unit=10000000n
for(const [label,entry] of Object.entries(tx)){
 const result=await read(()=>server.getTransaction(entry.hash))
 assert.equal(result.status,'SUCCESS')
 const envelope=result.envelopeXdr.toXDR('base64')
 const outer=TransactionBuilder.fromXDR(envelope,Networks.TESTNET)
 const inner=outer.innerTransaction||outer
 assert.equal(outer.hash().toString('hex'),entry.hash)
 if(entry.ledger!==undefined)assert.equal(result.ledger,entry.ledger)
 assert.equal(inner.operations.length,1)
 assert.equal(inner.source,bidders[['bid1','withdraw2'].includes(label)?1:0])
 const payer=outer.feeSource||inner.source
 const index=bidders.indexOf(payer)
 assert.equal(index,['bid1','withdraw2','createToken'].includes(label)?1:0)
 if(entry.payer!==undefined)assert.equal(index,entry.payer)
 for(const [signed,account] of [[outer,payer],[inner,inner.source]]){
  assert(signed.signatures.some(s=>Keypair.fromPublicKey(account).verify(signed.hash(),s.signature())))
 }
 const fee=result.resultXdr.feeCharged().toString()
 if(entry.fee!==undefined)assert.equal(fee,entry.fee)
 fees[index]+=BigInt(fee)
 const op=inner.operations[0]
 assert(!op.source||op.source===inner.source)
 if(label.startsWith('upload'))assert.deepEqual(scValToNative(result.returnValue),hash(label==='upload'?code:tokenCode))
 else if(['deploy','createToken'].includes(label))assert.equal(scValToNative(result.returnValue),label==='deploy'?sale:token)
 else {
  const call=op.func.invokeContract()
  const args=call.args().map(v=>scValToNative(v))
  assert.equal(Address.fromScAddress(call.contractAddress()).toString(),label==='transfer'?token:sale)
  const slot=Number(label.at(-1))
  let expected
  if(label.startsWith('bid'))expected=client.register(slot,round.bids[slot].toString('hex'))
  else if(label.startsWith('refund'))expected=client.refund(slot)
  else if(label==='settle'){
   assert.deepEqual(round.notes,[batch.subarray(1280,1312),batch.subarray(1312,1344)])
   assert.equal(round.raised,800000000n)
   expected=await client.settle({...round,notes:[]},batch)
  }else if(label.startsWith('withdraw')){
   const owner=[0,0,1][slot],amount=[10000000n,20000000n,50000000n][slot]*unit
   expected=await client.withdraw(round,{...vault,withdrawn},{slot:owner,amount,packet:claims[slot]})
   withdrawn[owner]+=amount
  }else if(label==='transfer'){
   assert.equal(call.functionName().toString(),'transfer')
   assert.deepEqual(args,[...bidders,unit])
  }else expected=client[label]()
  if(expected)assert.deepEqual(call.toXDR(),expected.body().invokeHostFunctionOp().hostFunction().invokeContract().toXDR())
  if(/^(bid|refund)/.test(label)){
   const event=result.events.contractEventsXdr.flat().find(e=>scValToNative(e.body().v0().topics()[0])==='transfer')
   const endpoints=label.startsWith('bid')?[bidders[slot],sale]:[sale,bidders[slot]]
   assert.equal(Address.contract(event.contractId()).toString(),xlm)
   assert.deepEqual(event.body().v0().topics().map(v=>scValToNative(v)),['transfer',...endpoints,'native'])
   assert.equal(scValToNative(event.body().v0().data()),bond.amount)
  }
 }
 receipts[label]={hash:entry.hash,ledger:result.ledger,createdAt:result.createdAt,envelope,fee,payer:index}
 console.log(label,'verified',result.ledger)
}
assert.deepEqual(vault.withdrawn,withdrawn)
assert.equal(vault.reclaimed,!!tx.reclaim)
const reserve=new Contract(token)
const holding=id=>read(()=>ledgerRead(server,reserve,'holding',new Address(id).toScVal()))
const locked=(vault.reclaimed?80000000n:100000000n)*unit
assert.equal(await holding(sale),locked-withdrawn[0]-withdrawn[1])
for(const [i,id] of bidders.entries()){
 const native=await read(()=>ledgerRead(server,null,'balance',new Address(id).toScVal()))
 assert.equal(bond.returned[i],!!tx['refund'+i])
 assert.equal(BigInt(start[i])-native-fees[i],bond.returned[i]?0n:bond.amount)
 assert.equal(await holding(id),(i===0?1000000000n*unit-locked:0n)+withdrawn[i]+(tx.transfer?(i===0?-unit:unit):0n))
}
console.log('Checked VCLM and XLM balances, total test fees',Number(fees[0]+fees[1])/1e7,'expires',new Date(expiry*1000).toISOString())
writeFileSync(dir+sale+'-receipts.json',JSON.stringify({sale,token,bidders,receipts},null,2))

