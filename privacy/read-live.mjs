import {Address,Asset,Contract,Networks,hash,rpc,TransactionBuilder,scValToNative,Keypair} from '@stellar/stellar-sdk'
import {readFileSync,writeFileSync} from 'node:fs'
import {auctionClient} from './auction-client.mjs'
import assert from 'node:assert/strict'
import {ledgerRead} from '../web/ledger.mjs'
const escrow=process.argv.includes('--escrow')
const {sale,tx,bidders,close,expiry,start}=JSON.parse(readFileSync('privacy/target/'+(escrow?'escrow.json':process.argv.includes('--replacement')?'replacement.json':'auction.json')))
const packet=readFileSync('privacy/target/'+sale+'.bin')
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:20000})
async function retry(read){
 for(let i=0;;i++){
  try{return await read()}catch(e){
   if(i>=3)throw Error(e.message)
   await new Promise(resolve=>setTimeout(resolve,1200))
  }
 }
}
assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET)
const code=await server.getContractWasmByContractId(sale)
assert.equal(hash(code).toString('hex'),escrow?'2a15a5e92ab7dfac82ff282f321ecfae7f5cc29d9babdc6db64b34234e5d59a6':'7910ebcce84c78bf07e9deba9c729b7918020195e13c00faf25dc8f2b1752ac7')
const round=await ledgerRead(server,new Contract(sale),'info')
assert.deepEqual(round.bidders,bidders)
assert.equal(round.close,BigInt(close))
assert.equal(round.expiry,BigInt(expiry))
const word=i=>packet.subarray(1216+32*i,1248+32*i)
const client=await auctionClient(code,sale)
const receipts={}
for(const [i,b] of round.bids.entries())if(b)assert.deepEqual(b,word(i))
console.log(sale,'verified code and bidders. Bids:',round.bids.filter(Boolean).length,'Notes:',round.notes.length,'Cancelled:',round.cancelled,'Expiry:',new Date(expiry*1000))
if(round.notes.length){
 assert.deepEqual(round.notes,[word(2),word(3)])
 assert.equal(round.raised,1000000000n)
 console.log('Settlement outputs match proof')
}
for(const [name,entry] of Object.entries(tx)){
 const result=await retry(()=>server.getTransaction(entry.hash))
 console.log(name,result.status,result.ledger)
 assert.equal(result.status,'SUCCESS')
 if(entry.ledger)assert.equal(result.ledger,entry.ledger)
 const envelope=result.envelopeXdr.toXDR('base64')
 const outer=TransactionBuilder.fromXDR(envelope,Networks.TESTNET)
 assert.equal(outer.hash().toString('hex'),entry.hash)
 if(outer.innerTransaction){
  assert(name==='upload'&&outer.feeSource===bidders[0])
  assert(outer.signatures.some(s=>Keypair.fromPublicKey(outer.feeSource).verify(outer.hash(),s.signature())))
 }
 const signed=outer.innerTransaction||outer
 assert.equal(signed.operations.length,1)
 assert.equal(signed.source,bidders[name==='bid1'?1:0])
 assert(signed.signatures.some(s=>Keypair.fromPublicKey(signed.source).verify(signed.hash(),s.signature())))
 const op=signed.operations[0]
 assert(!op.source || op.source===signed.source)
 if(name==='deploy'){
  assert.equal(scValToNative(result.returnValue),sale)
  const create=op.func.createContractV2()
  assert.deepEqual(create.executable().wasmHash(),hash(code))
  const args=[...bidders,BigInt(close),BigInt(expiry)]
  if(escrow)args.push(Asset.native().contractId(Networks.TESTNET))
  assert.deepEqual(create.constructorArgs().map(v=>scValToNative(v)),args)
 }else if(name==='upload'){
  assert.deepEqual(scValToNative(result.returnValue),hash(code))
 }else{
  const call=op.func.invokeContract()
  assert.equal(Address.fromScAddress(call.contractAddress()).toString(),sale)
  let expected
  if(name==='settle'){
   assert(result.createdAt>=close && result.createdAt<expiry)
   assert.equal(round.notes.length,2)
   expected=await client.settle({bidders,bids:round.bids,notes:[],cancelled:false},packet)
  }else if(escrow&&['refund0','refund1'].includes(name)){
   assert(result.ledger>tx.settle.ledger)
   expected=client.refund(Number(name.at(-1)))
  }else{
   assert(['bid0','bid1'].includes(name))
   assert(result.createdAt<close)
   const i=Number(name.at(-1))
   expected=client.register(i,word(i).toString('hex'))
  }
  assert.deepEqual(call.toXDR(),expected.body().invokeHostFunctionOp().hostFunction().invokeContract().toXDR())
 }
 receipts[name]={hash:entry.hash,ledger:result.ledger,createdAt:result.createdAt,envelope,fee:result.resultXdr.feeCharged().toString()}
 if(escrow&&/^(bid|refund)[01]$/.test(name)){
  const owner=bidders[Number(name.at(-1))]
  const [from,to]=name.startsWith('bid')?[owner,sale]:[sale,owner]
  const transfers=result.events.contractEventsXdr.flat().filter(event=>scValToNative(event.body().v0().topics()[0])==='transfer')
  assert.equal(transfers.length,1)
  const event=transfers[0]
  assert.equal(Address.contract(event.contractId()).toString(),Asset.native().contractId(Networks.TESTNET))
  assert.deepEqual(event.body().v0().topics().map(t=>scValToNative(t)),['transfer',from,to,'native'])
  assert.equal(scValToNative(event.body().v0().data()),1000000000n)
  receipts[name].transfer=event.toXDR('base64')
 }
}
if(escrow&&receipts.refund1){
 assert(!round.cancelled && receipts.refund0 && receipts.settle && receipts.bid0 && receipts.bid1)
 for(const [i,id] of bidders.entries()){
  const balance=await retry(()=>ledgerRead(server,null,'balance',new Address(id).toScVal()))
  const fees=Object.entries(receipts).filter(([name])=>(name==='bid1'?1:0)===i).reduce((sum,[,r])=>sum+BigInt(r.fee),0n)
  assert.equal(BigInt(start[i])-balance,fees)
  console.log('Account',i,'fully refunded. Test XLM fees',Number(fees)/1e7)
 }
}
if(process.argv.includes('--archive')){
 const path='privacy/target/'+sale+(receipts.settle?'-settled':'-bids')+'.json'
 writeFileSync(path,JSON.stringify({sale,network:Networks.TESTNET,wasm:hash(code).toString('hex'),receipts},null,2))
 console.log('Archived checked public transaction envelopes',path)
}
