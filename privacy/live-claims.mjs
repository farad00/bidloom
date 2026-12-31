import {Address,Asset,Contract,Keypair,Networks,Operation,StrKey,TransactionBuilder,hash,rpc,scValToNative,nativeToScVal,xdr} from '@stellar/stellar-sdk'
import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {createHmac} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {auctionClient} from './auction-client.mjs'
import {ledgerRead} from '../web/ledger.mjs'
const dir='privacy/target/',stage=process.argv[2],net=Networks.TESTNET
const seed=Buffer.from(readFileSync(0,'utf8').trim(),'base64')
assert.equal(seed.length,96)
const keys=[0,32].map(i=>Keypair.fromRawEd25519Seed(seed.subarray(i,i+32)))
const bidders=keys.map(k=>k.publicKey()),sponsor=bidders[0],address=new Address(sponsor)
assert.deepEqual(bidders,JSON.parse(readFileSync(dir+'escrow.json')).bidders)
function derive(label){return createHmac('sha256',seed.subarray(64)).update('veil-claims-test-v1/'+label).digest()}
function target(label){
 const salt=derive(label)
 const contractIdPreimage=xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({address:address.toScAddress(),salt}))
 const preimage=xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({networkId:hash(Buffer.from(net)),contractIdPreimage}))
 return [StrKey.encodeContract(hash(preimage.toXDR())),salt]
}
const [sale,salt]=target('auction'),[token,tokenSalt]=target('token')
const wasm=readFileSync(dir+'claims.wasm'),wasmHash=hash(wasm)
const tokenCode=readFileSync('fixture/target/wasm32v1-none/release/veil_fixture.wasm'),tokenHash=hash(tokenCode)
assert.equal(wasmHash.toString('hex'),'2c9429f2f33f239a04f3cb2140b23b0d87ddbae2a1212b977ec54043c6245ca9')
assert.equal(tokenHash.toString('hex'),'86b49a87e24b4457e605971bcaef780c6d70bd7c6ffb2f5748fd43d94e123d21')
const client=await auctionClient(wasm,sale)
const file=dir+'live-claims.json',bundle=dir+sale+'.json'
const state=existsSync(file)?JSON.parse(readFileSync(file)):{sale,bidders,token,sponsor,tx:{}}
function save(){writeFileSync(file+'.tmp',JSON.stringify(state,null,2));renameSync(file+'.tmp',file)}
assert.deepEqual([state.sale,state.token,state.bidders,state.sponsor],[sale,token,bidders,sponsor])
if(stage==='prepare'){
 save()
 if(!existsSync(bundle)){
  const {prepare}=await import('./prepare-claims.mjs')
  const result=await prepare(sale,bidders,i=>derive('password/'+i).toString('hex'))
  writeFileSync(bundle,JSON.stringify(result),{flag:'wx'})
 }
 console.log('Proofs and encrypted backups prepared for',sale,token)
 process.exit(0)
}
assert(['deploy','finish'].includes(stage))
const {packets}=JSON.parse(readFileSync(bundle))
const [packet,...proofs]=packets.map(b=>Buffer.from(b,'base64'))
const escrow=true
const bids=[packet.subarray(1216,1248),packet.subarray(1248,1280)]
const notes=[packet.subarray(1280,1312),packet.subarray(1312,1344)]
await client.settle({bids,bidders,notes:[],cancelled:false},packet)
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:35000})
server.httpClient.defaults.adapter='fetch'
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
   const prepared=await server.prepareTransaction(base)
   if(BigInt(prepared.fee)<=0xffffffffn&&label!=='createToken')return prepared
   prepared.tx.fee(1000)
   const inner=TransactionBuilder.fromXDR(prepared.toEnvelope().toXDR('base64'),net)
   inner.sign(keys[i])
   return TransactionBuilder.buildFeeBumpTransaction(bidders[label==='createToken'?1:i],'1000',inner,net)
  })
  console.log(label,'maximum test XLM fee',Number(tx.fee)/1e7)
  const payer=label==='createToken'?1:i
  const ceiling=label.startsWith('upload')||label==='createToken'?65000000000n:1000000000n
  const fees=Object.values(state.tx).filter(t=>t.payer===payer).reduce((v,t)=>v+BigInt(t.fee),0n)
  assert(BigInt(state.start[payer])-fees-BigInt(tx.fee)>2500000000n)
  assert(BigInt(tx.fee)<ceiling)
  tx.sign(keys[payer])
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
   if(label.startsWith('upload'))assert((label==='uploadToken'?tokenHash:wasmHash).equals(scValToNative(r.returnValue)))
   if(label==='deploy')assert.equal(String(scValToNative(r.returnValue)),sale)
   entry.ledger=r.ledger
   entry.payer=label==='createToken'?1:i
   entry.fee=r.resultXdr.feeCharged().toString()
   save()
   console.log(label,'confirmed',r.ledger)
   return
  }
  await wait(2000)
 }
 throw Error('Check pending transaction '+entry.hash)
}

const reserve=new Contract(token)
const addr=id=>new Address(id).toScVal()
const amount=n=>nativeToScVal(n,{type:'i128'})
const str=s=>nativeToScVal(s,{type:'string'})
const balance=id=>retry(()=>ledgerRead(server,reserve,'holding',addr(id)))
const CAP=1000000000000000n,SUPPLY=10n*CAP,unit=10000000n
async function vault(){
 const {entries}=await retry(()=>server.getLedgerEntries(new Contract(sale).getFootprint()))
 const item=entries[0].val.contractData().val().instance().storage().find(p=>p.key().u32()===2)
 const v=scValToNative(item.val())
 assert.equal(v.token,token)
 assert.equal(v.sponsor,sponsor)
 return v
}
async function main(){
 assert.equal((await retry(()=>server.getNetwork())).passphrase,net)
 if(!state.start){
  state.start=(await balances()).map(String)
  assert(state.start.every(v=>BigInt(v)>3000000000n)&&BigInt(state.start[0])>50000000000n)
  save()
 }
 if(stage==='deploy'){
  if(!state.tokenReady){
   const existing=await retry(()=>server.getLedgerEntries(xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({hash:tokenHash}))))
   if(!existing.entries.length||state.tx.uploadToken)await send('uploadToken',0,Operation.uploadContractWasm({wasm:tokenCode}))
   state.tokenReady=true;save()
  }
  await send('upload',0,Operation.uploadContractWasm({wasm}))
  await send('createToken',0,Operation.createCustomContract({address,salt:tokenSalt,wasmHash:tokenHash,constructorArgs:[addr(sponsor),str('Veil Claims Test'),str('VCLM')]}))
  assert(hash(await retry(()=>server.getContractWasmByContractId(token))).equals(tokenHash))
  if(!state.tx.deploy){
   assert.equal(await balance(sponsor),SUPPLY)
   state.close=Math.floor(Date.now()/1000)+330
   state.expiry=state.close+23*3600
   save()
  }
  await send('deploy',0,Operation.createCustomContract({address,salt,wasmHash,constructorArgs:client.constructorArgs(...bidders,BigInt(state.close),BigInt(state.expiry),token,sponsor)}))
 }
 assert(hash(await retry(()=>server.getContractWasmByContractId(sale))).equals(wasmHash))
 let round=await read()
 assert.deepEqual(round.bidders,bidders)
 assert.equal(round.close,BigInt(state.close))
 assert.equal(round.expiry,BigInt(state.expiry))
 assert(!round.cancelled)
 await vault()
 if(stage==='deploy'){
  if(!state.tx.bid1&&Date.now()>=state.close*1000)throw Error('Bidding closed')
  await send('fund',0,client.fund())
  assert((await vault()).funded)
  if(!state.tx.reclaim)assert.equal(await balance(sale),CAP)
  for(const [i,b] of bids.entries())await send('bid'+i,i,client.register(i,b.toString('hex')))
  round=await read()
  assert.deepEqual(round.bids,bids)
  if(!state.tx.refund0)await reconcile([1000000000n,1000000000n])
  console.log('Funded and verified, closing at',new Date(state.close*1000).toISOString())
  return
 }
 await finish(round)
}
main().catch(e=>{console.error(e.message?.slice(0,420),e.stack?.split('\n').filter(l=>l.includes('live-claims.mjs')).slice(-3));process.exitCode=1})
async function finish(round){
 assert.deepEqual(round.bids,bids)
 assert.equal(proofs.length,3)
 assert((await vault()).funded)
 assert(hash(await retry(()=>server.getContractWasmByContractId(token))).equals(tokenHash))
 if(!round.notes.length){
  if(Date.now()>=state.expiry*1000)throw Error('Settlement window expired. Check refund and reserve recovery.')
  const op=await client.settle(round,packet)
  await wait(Math.max(0,(state.close+8)*1000-Date.now()))
  await send('settle',0,op)
  round=await read()
 }
 assert.deepEqual(round.notes,notes)
 assert.equal(round.raised,800000000n)
 for(const i of [0,1])await send('refund'+i,0,client.refund(i))
 await checkBond([true,true])
 await send('reclaim',0,client.reclaim())
 assert((await vault()).reclaimed)
 const amounts=[10000000n,20000000n,50000000n].map(n=>n*unit)
 const withdrawn=[0n,0n]
 for(const [i,slot] of [0,0,1].entries()){
  const label='withdraw'+i
  const n=amounts[i]
  if(!state.tx[label]?.ledger){
   if(!state.tx[label]){
    const v=await vault()
    assert.deepEqual(v.withdrawn,withdrawn)
    assert.equal(await balance(sale),80000000n*unit-withdrawn[0]-withdrawn[1])
    const op=await client.withdraw(round,v,{slot,amount:n,packet:proofs[i]})
    await send(label,slot,op)
   }else await send(label,slot,null)
  }
  withdrawn[slot]+=n
  if(!state.tx['withdraw'+(i+1)]&&!state.tx.transfer){
   assert.deepEqual((await vault()).withdrawn,withdrawn)
   assert.equal(await balance(bidders[slot]),(slot===0?SUPPLY-80000000n*unit:0n)+withdrawn[slot])
   console.log('Verified withdrawal',i,Number(n/unit),'VCLM')
  }
 }
 assert.equal(await balance(sale),0n)
 assert.deepEqual((await vault()).withdrawn,withdrawn)
 await send('transfer',0,reserve.call('transfer',addr(bidders[0]),addr(bidders[1]),amount(unit)))
 assert.equal(await balance(sponsor),SUPPLY-50000001n*unit)
 assert.equal(await balance(bidders[1]),50000001n*unit)
 await reconcile([0n,0n])
 console.log('Verified both refunds, three withdrawals, reserve recovery and one VCLM transfer')
}


