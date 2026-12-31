import {Address,Asset,Contract,Keypair,Networks,Operation,StrKey,TransactionBuilder,hash,rpc,scValToNative,xdr} from '@stellar/stellar-sdk'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {auctionClient} from './auction-client.mjs'
import {ledgerRead} from '../web/ledger.mjs'
const dir='privacy/target/',stage=process.argv[2],net=Networks.TESTNET
const seed=Buffer.from(readFileSync(0,'utf8').trim(),'base64')
assert.equal(seed.length,96)
const keys=[0,32].map(i=>Keypair.fromRawEd25519Seed(seed.subarray(i,i+32)))
const replacement=process.argv.includes('--replacement')
const escrow=process.argv.includes('--escrow')
assert(!(replacement&&escrow))
const bidders=keys.map(k=>k.publicKey()),address=new Address(bidders[0])
const salt=replacement||escrow?hash(Buffer.concat([Buffer.from(escrow?'veil-escrow-v1':'veil-replacement-v1'),seed.subarray(64)])):seed.subarray(64)
const contractIdPreimage=xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({address:address.toScAddress(),salt}))
const preimage=xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({networkId:hash(Buffer.from(net)),contractIdPreimage}))
const sale=StrKey.encodeContract(hash(preimage.toXDR()))
const wasm=readFileSync(escrow?dir+'escrow-local.wasm':'contract/target/auction/wasm32v1-none/release/veil_batch.wasm'),wasmHash=hash(wasm)
assert.equal(wasmHash.toString('hex'),escrow?'2a15a5e92ab7dfac82ff282f321ecfae7f5cc29d9babdc6db64b34234e5d59a6':'7910ebcce84c78bf07e9deba9c729b7918020195e13c00faf25dc8f2b1752ac7')
const client=await auctionClient(wasm,sale)
const file=dir+(escrow?'escrow.json':replacement?'replacement.json':'auction.json'),save=()=>writeFileSync(file,JSON.stringify(state,null,2))
const state=existsSync(file)?JSON.parse(readFileSync(file)):{sale,bidders,tx:{}}
assert.equal(state.sale,sale)
assert.deepEqual(state.bidders,bidders)
if(stage==='init'){ save(); console.log('Reserved Testnet ID',sale);process.exit(0) }
assert(['deploy','check'].includes(stage))
const packet=readFileSync(dir+sale+'.bin')
const bids=[packet.subarray(1216,1248),packet.subarray(1248,1280)]
const notes=[packet.subarray(1280,1312),packet.subarray(1312,1344)]
await client.settle({bids,bidders,notes:[],cancelled:false},packet)
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:20000})
async function retry(fn){
 for(let i=0;;i++)try{return await fn()}catch(err){
  if(i>=3)throw err
  await wait(1600)
 }
}
const read=()=>retry(()=>ledgerRead(server,new Contract(sale),'info'))
const balances=()=>Promise.all(bidders.map(id=>retry(()=>ledgerRead(server,null,'balance',new Address(id).toScVal()))))
async function checkBond(returned){
 const {entries}=await retry(()=>server.getLedgerEntries(new Contract(sale).getFootprint()))
 const item=entries[0].val.contractData().val().instance().storage().find(p=>p.key().u32()===1)
 const bond=scValToNative(item.val())
 assert.equal(bond.asset,Asset.native().contractId(net))
 assert.equal(bond.amount,1000000000n)
 assert.deepEqual(bond.returned,returned)
}
async function reconcile(locked){
 const current=await balances()
 for(const [i,value] of current.entries()){
  const fees=Object.values(state.tx).filter(r=>r.payer===i).reduce((sum,r)=>sum+BigInt(r.fee),0n)
  assert.equal(BigInt(state.start[i])-value-fees,locked[i])
 }
 console.log('Verified account debits excluding fees (stroops)',locked.map(String))
}
async function send(label,i,op){
 if(state.tx[label]?.ledger)return
 if(!state.tx[label]){
  let tx=await retry(async()=>{
   const acct=await server.getAccount(bidders[i])
   const base=new TransactionBuilder(acct,{networkPassphrase:net,fee:'1000'}).addOperation(op).setTimeout(180).build()
   if(escrow&&label==='upload'){
    const estimate=await server.simulateTransaction(base)
    assert(rpc.Api.isSimulationSuccess(estimate))
    const data=estimate.transactionData.build()
    if(BigInt(data.resourceFee().toString())+1000n>0xffffffffn){
     const envelope=base.toEnvelope()
     envelope.v1().tx().ext(new xdr.TransactionExt(1,data))
     const inner=TransactionBuilder.fromXDR(envelope.toXDR('base64'),net)
     inner.sign(keys[i])
     return TransactionBuilder.buildFeeBumpTransaction(bidders[i],'1000',inner,net)
    }
    return rpc.assembleTransaction(base,estimate).build()
   }
   return server.prepareTransaction(base)
  })
  console.log(label,'maximum test XLM fee',Number(tx.fee)/1e7)
  const ceiling=escrow?(label==='upload'?10000000000n:1000000000n):(label==='upload'?500000000n:100000000n)
  assert(BigInt(tx.fee)<ceiling)
  tx.sign(keys[i])
  state.tx[label]={hash:tx.hash().toString('hex')}
  save()
  console.log(label,state.tx[label].hash)
  const sent=await retry(()=>server.sendTransaction(tx))
  if(!['PENDING','DUPLICATE'].includes(sent.status))throw Error(label+' '+sent.status)
 }
 const entry=state.tx[label]
 for(let poll=0;poll<45;poll++){
  const r=await retry(()=>server.getTransaction(entry.hash))
  if(r.status==='FAILED')throw Error('Failed '+label)
  if(r.status==='SUCCESS'){
   if(label==='upload')assert(wasmHash.equals(scValToNative(r.returnValue)))
   if(label==='deploy')assert.equal(String(scValToNative(r.returnValue)),sale)
   entry.ledger=r.ledger
   entry.payer=i
   entry.fee=r.resultXdr.feeCharged().toString()
   save()
   console.log(label,'confirmed',r.ledger)
   return
  }
  await wait(2000)
 }
 throw Error('Check pending transaction '+entry.hash)
}
async function main(){
 assert.equal((await retry(()=>server.getNetwork())).passphrase,net)
 if(stage==='deploy'){
  if(state.expiry && Date.now()>=state.expiry*1000 && !state.tx.settle)throw Error('Expired auction. No transaction sent.')
  for(const id of bidders){
   const acct=await retry(()=>server.getAccount(id).catch(e=>{if(/not found/i.test(e.message))return null;throw e}))
   if(!acct){
    const res=await fetch('https://friendbot.stellar.org/?addr='+id,{signal:AbortSignal.timeout(60000)})
    if(!res.ok)throw Error('Friendbot '+res.status)
    console.log('Funded',id)
   }
  }
  if(escrow&&!state.start){
   assert.deepEqual(bidders,JSON.parse(readFileSync(dir+'replacement.json')).bidders)
   state.start=(await balances()).map(String)
   assert(state.start.every(v=>BigInt(v)>2000000000n))
   save()
  }
  if(replacement){
   const original=JSON.parse(readFileSync(dir+'auction.json'))
   assert.deepEqual(original.bidders,bidders)
   assert(Date.now()>=original.expiry*1000)
   const previous=await retry(()=>server.getContractWasmByContractId(original.sale))
   assert(wasmHash.equals(hash(previous)))
  }else await send('upload',0,Operation.uploadContractWasm({wasm}))
  if(!state.tx.deploy){
   state.close=Math.floor(Date.now()/1000)+150
   state.expiry=state.close+23*3600
   save()
  }
  await send('deploy',0,Operation.createCustomContract({address,salt,wasmHash,constructorArgs:client.constructorArgs(...bidders,BigInt(state.close),BigInt(state.expiry))}))
 }
 const code=await retry(()=>server.getContractWasmByContractId(sale))
 assert(wasmHash.equals(hash(code)))
 let round=await read()
 assert.deepEqual(round.bidders,bidders)
 assert.equal(round.close,BigInt(state.close))
 assert.equal(round.expiry,BigInt(state.expiry))
 assert(!round.cancelled)
 if(stage==='deploy'&&!round.notes.length){
  if(escrow)await checkBond([false,false])
  for(const [i,b] of bids.entries()){
   await send('bid'+i,i,client.register(i,b.toString('hex')))
  }
  round=await read()
  assert.deepEqual(round.bids,bids)
  if(escrow)await reconcile([1000000000n,1000000000n])
  const op=await client.settle(round,packet)
  console.log('Verified bids. Close time',new Date(state.close*1000).toISOString())
  await wait(Math.max(0,(state.close+8)*1000-Date.now()))
  await send('settle',0,op)
  round=await read()
 }
 assert.deepEqual(round.bids,bids)
 assert.deepEqual(round.notes,notes)
 assert.equal(round.raised,1000000000n)
 console.log('Verified Testnet settlement',sale,round.raised.toString(), 'stroops nominal')
 if(escrow){
  if(stage==='deploy'){
   for(const i of [0,1]){
    await send('refund'+i,0,client.refund(i))
    if(i===0&&!state.tx.refund1){
     await checkBond([true,false])
     await reconcile([0n,1000000000n])
    }
   }
  }
  await checkBond([true,true])
  await reconcile([0n,0n])
 }
}
main().catch(e=>{console.error(e.message.slice(0,550),e.stack?.split('\n').filter(l=>l.includes('live.mjs')).slice(-2));process.exitCode=1})



