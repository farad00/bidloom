import {rpc,Address,Asset,Contract,Keypair,Networks,Operation,StrKey,TransactionBuilder,contract,hash,scValToNative,xdr} from '@stellar/stellar-sdk'
import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {createHmac} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {ledgerRead} from '../web/ledger.mjs'
import {poolScopes,checkPoolSignals} from '../web/pool-batch.mjs'
import {quote} from '../web/math.mjs'
const net=Networks.TESTNET,stage=process.argv[2],dir='privacy/target/',record=process.env.BIDLOOM_JOB?process.env.BIDLOOM_JOB+'/traders.json':dir+'traders-v1.json'
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:20000})
server.httpClient.defaults.adapter='fetch'
const seed=Buffer.from(readFileSync(0,'utf8').trim(),'base64')
assert.equal(seed.length,64)
const derive=id=>createHmac('sha256',seed).update('veil-testnet-pool-v1/'+id).digest()
const keys=[0,1,2,3].map(i=>Keypair.fromRawEd25519Seed(derive('account/'+i)))
const accounts=keys.map(k=>k.publicKey())
const pool='CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5',asset='CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD'
const wasm=readFileSync(dir+'pool.wasm'),digest=hash(wasm),spec=await contract.Spec.fromWasm(wasm)
assert.equal(digest.toString('hex'),'caa65a1c14ac00f756cccaa7dd40214da8136296ae6033269591fb195d7765d6')
const market=new Contract(pool),token=new Contract(asset)
const state=existsSync(record)?JSON.parse(readFileSync(record)):{accounts,pool,asset,tx:{}}
assert.deepEqual([state.accounts,state.pool,state.asset],[accounts,pool,asset])
function save(){writeFileSync(record+'.tmp',JSON.stringify(state,null,2));renameSync(record+'.tmp',record)}
async function retry(fn){for(let i=0;;i++)try{return await fn()}catch(e){if(i>=2)throw e;await wait(1000)}}
const xlm=id=>retry(()=>ledgerRead(server,null,'balance',new Address(id).toScVal()))
const holding=id=>retry(()=>ledgerRead(server,token,'holding',new Address(id).toScVal()))
const info=c=>retry(()=>ledgerRead(server,c,'info'))
async function preflight(){
 assert.equal((await retry(()=>server.getNetwork())).passphrase,net)
 const {entries}=await retry(()=>server.getLedgerEntries(market.getFootprint(),token.getFootprint()))
 const codes=entries.map(e=>e.val.contractData().val().instance().executable().wasmHash().toString('hex'))
 assert.deepEqual(codes.sort(),['38023c7a152a2ab3abe8313459ac9b5e527776f69360045f69803eca6e27c93e','86b49a87e24b4457e605971bcaef780c6d70bd7c6ffb2f5748fd43d94e123d21'])
 const m=await info(market)
 assert(m.state===1&&m.asset===asset&&m.xlm===Asset.native().contractId(net))
 console.log('Testnet verified. VORB pool XLM',Number(m.x)/1e7)
}
async function send(name,i,ops){
 if(state.tx[name]?.ledger)return
 assert(stage!=='verify')
 if(state.tx[name]&&!state.tx[name].ledger){
  const check=await retry(()=>server.getTransaction(state.tx[name].hash))
  if(check.status==='FAILED'){
   (state.failed??=[]).push({...state.tx[name],name,ledger:check.ledger,fee:check.resultXdr.feeCharged().toString()})
   delete state.tx[name];save()
  }
 }
 if(!state.tx[name]){
  const account=await retry(()=>server.getAccount(accounts[i]))
  const builder=new TransactionBuilder(account,{networkPassphrase:net,fee:'1000'})
  for(const op of ops)builder.addOperation(op)
  const base=builder.setTimeout(240).build()
  let tx=base
  if(name!=='accounts'){
   tx=await retry(()=>server.prepareTransaction(base))
   assert(tx.source===accounts[i]&&tx.operations.length===1&&!tx.operations[0].source)
   assert.deepEqual(tx.operations[0].func.toXDR(),base.operations[0].func.toXDR())
   if(BigInt(tx.fee)>0xffffffffn){
    tx.tx.fee(1000)
    const inner=TransactionBuilder.fromXDR(tx.toEnvelope().toXDR('base64'),net)
    inner.sign(keys[i])
    tx=TransactionBuilder.buildFeeBumpTransaction(accounts[i],'1000',inner,net)
   }
  }
  const fee=BigInt(tx.fee)
  console.log(name,'max test XLM fee',Number(fee)/1e7)
  assert(fee>0n&&fee<(name==='upload'?65000000000n:1000000000n))
  assert(await xlm(accounts[i])>fee+30000000n)
  tx.sign(keys[i])
  state.tx[name]={hash:tx.hash().toString('hex'),payer:i}
  save()
  const sent=await retry(()=>server.sendTransaction(tx))
  assert(['PENDING','DUPLICATE'].includes(sent.status),name+' '+sent.status)
 }
 const entry=state.tx[name]
 for(let j=0;j<40;j++){
  const r=await retry(()=>server.getTransaction(entry.hash))
  if(r.status==='FAILED')throw Error('Failed '+name)
  if(r.status==='SUCCESS'){
   if(name==='upload')assert(digest.equals(scValToNative(r.returnValue)))
   if(name.endsWith('Deploy'))assert.equal(scValToNative(r.returnValue),state[name==='walletDeploy'?'walletBuy':name.slice(0,-6)].executor)
   entry.ledger=r.ledger;entry.fee=r.resultXdr.feeCharged().toString()
   save();console.log(name,'confirmed',entry.ledger,entry.hash)
   return
  }
  await wait(1800)
 }
 throw Error('Pending '+name)
}
async function setup(){
 save()
 if(!state.funded){
  const id=accounts[0]
  if(!await xlm(id).catch(e=>{if(!e.message.includes('Account not found'))throw e;return 0n})){
   const r=await fetch('https://friendbot.stellar.org/?addr='+id,{signal:AbortSignal.timeout(35000)})
   assert(r.ok,'Friendbot '+r.status)
  }
  state.funded=String(await xlm(id));save()
 }
 await send('accounts',0,accounts.slice(1).map(destination=>Operation.createAccount({destination,startingBalance:'200'})))
 if(!process.env.BIDLOOM_JOB)await send('upload',0,[Operation.uploadContractWasm({wasm})])
 console.log('Disposable test XLM balances',(await Promise.all(accounts.map(xlm))).map(n=>Number(n)/1e7))
}
async function main(){
 await preflight()
 if(stage.startsWith('wallet-')){
  const {walletRound}=await import('./wallet-round.mjs')
  return walletRound({stage,accounts,state,identity,derive,save,send,info,market,digest,spec,server})
 }
 if(stage==='setup')return setup()
 return run(stage)
}
main().then(()=>process.exit(0)).catch(e=>{console.error(String(e.message).slice(0,400),e.stack?.split('\n').filter(l=>l.includes('trade-live.mjs')).slice(-3));process.exit(1)})
function identity(side){
 const address=new Address(accounts[0]),salt=derive('sale/'+side)
 const contractIdPreimage=xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({address:address.toScAddress(),salt}))
 const pre=xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({networkId:hash(Buffer.from(net)),contractIdPreimage}))
 return {address,salt,executor:StrKey.encodeContract(hash(pre.toXDR()))}
}
const now=()=>Math.floor(Date.now()/1000)
const together=async fn=>{
 for(let i=0;i<4;i++)await fn(i)
}
async function run(stage){
 assert(process.env.BIDLOOM_JOB?state.tx.accounts?.ledger:state.tx.upload?.ledger)
 for(const side of ['buy','sell']){
  if(stage!==side&&!['verify','refund'].includes(stage))continue
  if(!state[side]&&stage!==side)continue
  const {address,salt,executor}=identity(side)
  const buy=side==='buy',deposit=buy?2000000n:2000000000000n
  if(buy)assert(deposit*4n<=10000000n)
  const instance=new Contract(executor)
  const op=(name,args)=>instance.call(name,...spec.funcArgsToScVals(name,args))
  const read=async()=>{
   const b=await info(instance)
   assert.deepEqual(b.traders,accounts)
   assert(b.buy===buy&&b.deposit===deposit&&b.deadline===BigInt(state[side].deadline)&&b.close===BigInt(state[side].close))
   return b
  }
  if(stage==='verify'||stage==='refund'){
   if(!state.tx[side+'Deploy']?.ledger)continue
   const b=await read()
   console.log(side,executor,'registered',b.orders.map(Boolean),'notes',b.notes.length,'redeemed',b.paid,'remaining',b.input_left,b.output_left)
   if(stage==='refund'&&!b.notes.length&&now()>=b.close&&(now()>b.deadline||b.orders.some(o=>!o))){
    await together(async slot=>{if(b.orders[slot]&&!b.paid[slot])await send(side+'Refund'+slot,slot,[op('refund',{slot})])})
   }
   continue
  }
  if(!state[side]){
   if(!buy)assert(state.buy?.verified)
   const before=await Promise.all(accounts.map(holding))
   if(!buy)assert(before.every(n=>n>=deposit),'Insufficient test token inventory')
   state[side]={executor,close:now()+(process.env.BIDLOOM_JOB?110:180),deadline:now()+3600,before:before.map(String)}
   save()
  }
  const s=state[side]
  assert.equal(s.executor,executor)
  const close=BigInt(s.close),deadline=BigInt(s.deadline)
  const terms={executor,pool,asset,buy,round:1n,accounts,deadline,minimum:s.minimum}
  const nonce=accounts.map((_,i)=>BigInt('0x'+derive(side+'/order/'+i).subarray(0,31).toString('hex')))
  const {makeProofs}=await import('./trade-proofs.mjs')
  const reserves=s.input?{x:BigInt(s.x),y:BigInt(s.y)}:await info(market)
  const {orders,minimum,exec,claims}=await makeProofs(terms,reserves,nonce)
  if(buy)assert(exec.input<=8000000n)
  if(!s.minimum){s.minimum=minimum;save()}
  console.log(side,'proofs verified. Registration closes',new Date(s.close*1000).toISOString())
  await send(side+'Deploy',0,[Operation.createCustomContract({address,salt,wasmHash:digest,constructorArgs:spec.funcArgsToScVals('__constructor',{traders:accounts,buy,deposit,close,deadline})})])
  const code=await retry(()=>server.getLedgerEntries(instance.getFootprint()))
  assert(code.entries[0].val.contractData().val().instance().executable().wasmHash().equals(digest))
  const before=await read()
  if(!before.orders.every(Boolean))assert(now()<s.close,'Registration closed')
  await together(async i=>{
   if(before.orders[i])assert(orders[i].equals(before.orders[i]))
   else await send(side+'Register'+i,i,[op('register',{slot:i,order:orders[i]})])
  })
  const registered=await read()
  assert(orders.every((o,i)=>o.equals(registered.orders[i])))
  if(!registered.notes.length){
   assert.equal(registered.input_left,deposit*4n)
   console.log('All deposits verified. Waiting for bidding to close.')
   await wait(Math.max(0,s.close+7-now())*1000)
   assert(now()<s.deadline)
   const fresh=await info(market)
   assert(fresh.x===reserves.x&&fresh.y===reserves.y,'Reserves changed. Reprove against the new pool.')
   Object.assign(s,{x:String(fresh.x),y:String(fresh.y),input:String(exec.input),output:String(exec.output)})
   save()
   await send(side+'Execute',0,[op('execute',exec)])
  }
  const settled=await read()
  assert(exec.notes.every((o,i)=>o.equals(settled.notes[i])))
  await together(async i=>{
   if(!settled.paid[i])await send(side+'Redeem'+i,i,[op('redeem',claims[i])])
  })
  const end=await read()
  assert(end.paid.every(Boolean)&&end.input_left===0n&&end.output_left===0n)
  const after=await Promise.all(accounts.map(holding))
  for(const [i,n] of after.entries())assert.equal(n-BigInt(s.before[i]),buy?claims[i].amount:claims[i].refund-deposit)
  assert.equal(await holding(executor),0n)
  s.verified=true;save()
  console.log(side,'verified four payouts, token balances and zero remaining liabilities',executor)
 }
}
