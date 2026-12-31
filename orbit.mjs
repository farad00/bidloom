import './web/factory.js'
import {Address,Asset,Contract,Networks,Keypair,rpc,TransactionBuilder,nativeToScVal,scValToNative} from '@stellar/stellar-sdk'

import {setTimeout as wait} from 'node:timers/promises'
import {appendFileSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {ledgerRead} from './web/ledger.mjs'
import {unit,quote,format} from './web/math.mjs'
const net=Networks.TESTNET, server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:20000})
const factory=new Contract(globalThis.VEIL_FACTORY)
const file='orbit-receipts.jsonl'
const addr=id=>new Address(id).toScVal(),val=(v,type)=>nativeToScVal(v,{type})
const log=(action,data={})=>{
 const entry={time:new Date().toISOString(),action,...data}
 console.log(JSON.stringify(entry));appendFileSync(file,JSON.stringify(entry)+'\n')
}
async function retry(fn,n=5){
 for(let i=1;;i++)try{return await fn()}catch(e){
  if(i>=n)throw e
  console.log('Retry',i,e.message.slice(0,130));await wait(1400)
 }
}
const read=(...args)=>retry(()=>ledgerRead(server,...args))
const stage=process.argv[2]
assert(['fund','claim','buy','sell'].includes(stage))
const seed=readFileSync(0,'utf8').trim()
assert(/^[0-9a-f]{256}$/i.test(seed),'Missing encrypted Testnet credentials')
const block=i=>Buffer.from(seed.slice(64*i,64*i+64),'hex')
const signers=[0,1].map(i=>Keypair.fromRawEd25519Seed(block(i)))
const ids=signers.map(k=>k.publicKey())
async function send(i,label,op){
 const tx=await retry(async()=>{
  const account=await server.getAccount(ids[i])
  const base=new TransactionBuilder(account,{networkPassphrase:net,fee:'1000'}).addOperation(op).setTimeout(180).build()
  return server.prepareTransaction(base)
 })
 tx.sign(signers[i])
 const hash=tx.hash().toString('hex')
 log('sending',{label,hash})
 const sent=await retry(()=>server.sendTransaction(tx))
 if(!['PENDING','DUPLICATE'].includes(sent.status))throw Error(label+' '+sent.status+' '+sent.errorResult?.result().switch().name)
 for(let t=0;t<50;t++){
  await wait(1800)
  const r=await retry(()=>server.getTransaction(hash))
  if(r.status==='FAILED')throw Error(label+' failed '+hash)
  if(r.status==='SUCCESS'){
   log(label,{hash,ledger:r.ledger,fee:r.resultXdr.feeCharged().toString()})
   return {value:r.returnValue?scValToNative(r.returnValue):null,fee:BigInt(r.resultXdr.feeCharged().toString())}
  }
 }
 throw Error('Check '+hash)
}
async function main(){
 
 assert.equal((await retry(()=>server.getNetwork())).passphrase,net)
 const cfg=await read(factory,'config')
 assert.equal(cfg.payment,Asset.native().contractId(net))
 assert.equal(cfg.count,2)
 const item=await read(factory,'listing',val(1,'u32'))
 assert.equal(item.creator,ids[0]);assert.equal(item.ticker,'VORB')
 assert.equal(item.sale,'CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5')
 const launch={value:item.sale}
 const sale=new Contract(launch.value),info=()=>read(sale,'info')
 const s=await info(),token=new Contract(s.asset)
 log('contracts',{sale:launch.value,asset:s.asset})
 assert.equal(s.creator,ids[0])
 const bal=i=>read(new Contract(cfg.payment),'balance',addr(ids[i]))
 const holding=id=>read(token,'holding',addr(id))
 const both=fn=>Promise.all([0,1].map(fn))
 assert.equal(s.bids,2)
 assert.equal(s.lots,160n)
 assert.equal(s.asset,'CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD')
 assert(BigInt((await server.getLatestLedger()).closeTime)>=s.end)
 const bids=await both(i=>read(sale,'bid',addr(ids[i])))
 assert(bids.every(b=>b.lots===80))
 if(stage==='fund'){
  if(s.state===0)await send(0,'fund',sale.call('fund',addr(ids[0])))
  const pool=await info()
  assert.equal(pool.state,1)
  assert.equal(pool.x,200n*unit)
  assert.equal(pool.y,900000000n*unit)
  return
 }
 assert.equal(s.state,1)
 if(stage==='claim'){
 const before=await both(bal)
 log("before claims",{balances:before.map(String)})
 const claims=await both(async i=>(await read(sale,'bid',addr(ids[i]))).claimed?null:send(i,'claim '+i,sale.call('claim',addr(ids[i]))))
 await both(async i=>{
  if(!claims[i])return
  const refund=await bal(i)+claims[i].fee-before[i],tokens=await holding(ids[i])
  log('verified claim '+i,{refund:format(refund),tokens:format(tokens)})
  assert.equal(refund,50n*unit);assert.equal(tokens,50000000n*unit)
 })
 return
 }
 assert(bids.every(b=>b.claimed))
 {
  const buy=stage==='buy'
  const history=readFileSync(file,'utf8').trim().split('\n').map(line=>JSON.parse(line))
  const label=buy?'buy':'sell'
  if(history.some(r=>r.action===label))return
  if(!buy)assert(history.some(r=>r.action==='buy')||JSON.parse(readFileSync('web/orbit.json','utf8')).receipts.some(r=>r.label==='buy'))
  assert(!history.some(r=>r.label===label),'Check pending swap before retry')
  const pre=await info(),n=buy?unit:1000000n*unit
  const expected=buy?quote(pre.x,pre.y,n):quote(pre.y,pre.x,n)
  const out=await send(0,buy?'buy':'sell',sale.call('swap',addr(ids[0]),val(buy,'bool'),val(n,'i128'),val(expected*995n/1000n,'i128'),val(BigInt(Math.floor(Date.now()/1000)+150),'u64')))
  const post=await info()
  assert.equal(out.value,expected)
  assert(post.x*post.y>=pre.x*pre.y)
  assert.equal(await holding(launch.value),post.y)
  log('reserves',{input:format(n),output:format(out.value),xlm:format(post.x),vorb:format(post.y)})
 }
 log('complete')
}
main().catch(e=>{console.error(e.message.slice(0,550),e.cause?.message);process.exitCode=1})
