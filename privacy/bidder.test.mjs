import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {bidder,bidScope} from '../web/bidder.mjs'
import {openBid} from '../web/backup.mjs'
import {verifyBids} from '../web/evidence.mjs'
import orbit from '../web/orbit.json' with {type:'json'}
const require=createRequire(import.meta.url)
async function load(name){
 const dir='./target/zk/'+name+'_js/'
 return require(dir+'witness_calculator.js')(readFileSync(new URL(dir+name+'.wasm',import.meta.url)))
}
const records=await verifyBids()
const ctx=records.map(({account},slot)=>({sale:orbit.sale,slot,account}))
const scope=await Promise.all(ctx.map(c=>bidScope(c.sale,c.slot,c.account)))
test('Testnet bidder scopes match the verified proof packet',()=>{
 const bytes=readFileSync('privacy/fixtures/vorb-batch.bin')
 assert.equal(scope.map(x=>x.toString(16).padStart(64,'0')).join(''),bytes.subarray(-64).toString('hex'))
})
test('independent bidders can check their own allocation and reject altered refunds',async()=>{
 const api=bidder(await load('opening'))
 const passwords=['test-only-password-1','test-only-password-2']
 const lots=records.map(r=>r.lots)
 const prepared=[]
 for(const [i,c] of ctx.entries())prepared.push(await api.prepare(c,lots[i],passwords[i]))
 const nonce=await Promise.all(prepared.map(async({backup},i)=>{
  assert.equal(JSON.parse(backup).format,'veil-reveal-v1')
  const rec=await openBid(backup,passwords[i],ctx[i].sale,ctx[i].account)
  return BigInt('0x'+rec.salt)
 }))
 const batch=await load('batch')
 const out=await batch.calculateWitness({scope,lots,nonce},true)
 const words=out.slice(1,5).map(n=>n.toString(16).padStart(64,'0'))
 const round={bidders:ctx.map(c=>c.account),bids:words.slice(0,2),notes:words.slice(2)}
 assert.deepEqual(prepared.map(p=>p.bid),round.bids)
 for(const [i,c] of ctx.entries()){
  const check=(paid,r=round)=>api.check(c,prepared[i].backup,passwords[i],r,paid)
  assert.deepEqual(await check(500000000n),{tokens:500000000000000n,refund:500000000n})
  await assert.rejects(check(499999999n),/does not match/)
  await assert.rejects(check(500000000n,{...round,notes:[...round.notes].reverse()}),/does not match/)
 }
 await assert.rejects(api.prepare(ctx[0],10,''),/password/)
})
test('withdrawal circuit matches settlement and enforces remaining balance',async()=>{
 const calc=await load('withdraw')
 const lots=[80,80],nonce=[123n,456n]
 const settled=await (await load('batch')).calculateWitness({lots,nonce,scope},true)
 const base={paid:500000000n,nonce:nonce[0],scope:scope[0],prior:100000000n,amount:499999900000000n}
 const valid=await calc.calculateWitness(base,true)
 assert.deepEqual(valid.slice(1,5),[settled[3],base.scope,base.prior,base.amount])
 for(const edit of [{amount:0n},{amount:base.amount+1n},{prior:-1n},{paid:1000000001n},{nonce:1n<<248n}]){
  const fresh=await load('withdraw')
  await assert.rejects(fresh.calculateWitness({...base,...edit},true))
 }
})
test('encrypted allocation restores current balance and refuses excess withdrawals',async()=>{
 const api=bidder(await load('opening'))
 const context=ctx[0],password='unit-test-backup-42'
 const {bid,backup}=await api.prepare(context,80,password)
 const record=await openBid(backup,password,context.sale,context.account)
 const values=await (await load('batch')).calculateWitness({lots:[80,80],nonce:[BigInt('0x'+record.salt),234n],scope},true)
 const round={bidders:ctx.map(c=>c.account),bids:[bid],notes:[values[3].toString(16).padStart(64,'0')]}
 const saved=await api.allocationBackup(context,backup,password,round,500000000n)
 assert.equal(JSON.parse(saved).format,'veil-reveal-v1')
 const vault={funded:true,withdrawn:[123n,0n]}
 const result=await api.recover(context,saved,password,round,vault)
 assert.deepEqual(result,{tokens:500000000000000n,withdrawn:123n,available:499999999999877n})
 await assert.rejects(api.recover(context,saved,'wrong',round,vault),/password/)
 await assert.rejects(api.recover(context,saved,password,round,{...vault,withdrawn:[result.tokens+1n]}),/balance/)
 await assert.rejects(api.withdrawal(context,saved,password,round,vault,result.available+1n),/amount/)
})
test('only the matching backup can open delivery and amount must match settlement',async()=>{
 const {prepareDelivery,sealAllocation,receiveAllocation}=await import('../web/allocation.mjs')
 const api=bidder(await load('opening')),password='test-only-password-3'
 const prepared=await api.prepare(ctx[0],80,password)
 const record=await openBid(prepared.backup,password,ctx[0].sale,ctx[0].account)
 const out=await (await load('batch')).calculateWitness({lots:[80,80],scope,nonce:[BigInt('0x'+record.salt),123n]},true)
 const round={bidders:ctx.map(c=>c.account),bids:[prepared.bid],notes:[out[3].toString(16).padStart(64,'0')]}
 const receiver=await prepareDelivery(ctx[0],prepared.backup,password)
 const other=await prepareDelivery(ctx[0],prepared.backup,password)
 const send=n=>sealAllocation(ctx[0],prepared.bid,receiver.recipient,n)
 const envelope=await send(500000000n)
 const open=(msg,r=receiver)=>receiveAllocation(api,ctx[0],r.backup,password,round,msg)
 const saved=await open(envelope)
 const balance=await api.recover(ctx[0],saved,password,round,{funded:true,withdrawn:[1n,0n]})
 assert.equal(balance.available,499999999999999n)
 await assert.rejects(open(envelope,other))
 await assert.rejects(open(await send(499999999n)),/does not match/)
 await assert.rejects(open({...envelope,data:(envelope.data[0]==='A'?'B':'A')+envelope.data.slice(1)}))
})
import {calculator,recoverAllocation} from '../web/recovery.mjs'
test('public browser circuit checks encrypted backups and delivery envelopes without private project files',async()=>{
 const bytes=readFileSync('web/opening.wasm')
 const api=await calculator(bytes)
 await assert.rejects(calculator(bytes.subarray(1)),/circuit/)
 const {prepareDelivery,sealAllocation}=await import('../web/allocation.mjs')
 const password='unit-test-password'
 const {bid,backup}=await api.prepare(ctx[0],30,password)
 const record=await openBid(backup,password,ctx[0].sale,ctx[0].account)
 const out=await (await load('batch')).calculateWitness({lots:[30,50],scope,nonce:[BigInt('0x'+record.salt),321n]},true)
 const round={bidders:ctx.map(c=>c.account),bids:[bid],notes:[out[3].toString(16).padStart(64,'0')]}
 const state={round,vault:{funded:true,withdrawn:[100000000000000n,0n]}}
 const receiver=await prepareDelivery(ctx[0],backup,password)
 const msg=await sealAllocation(ctx[0],bid,receiver.recipient,300000000n)
 const {balance,updated}=await recoverAllocation(api,ctx[0],state,receiver.backup,password,JSON.stringify(msg))
 assert.equal(balance.available,200000000000000n)
 assert.deepEqual((await recoverAllocation(api,ctx[0],state,updated,password)).balance,balance)
 await assert.rejects(recoverAllocation(api,ctx[1],state,updated,password),/wallet/)
 await assert.rejects(recoverAllocation(api,ctx[0],state,updated,'incorrect'),/password/)
 await assert.rejects(recoverAllocation(api,ctx[0],state,JSON.stringify(record),password),/Encrypted/)
 await assert.rejects(recoverAllocation(api,ctx[0],state,updated,password,'x'.repeat(4097)),/envelope/)
})
import {eligibleBidder,prepareRegistration} from '../web/registration.mjs'
import {Asset,Networks} from '@stellar/stellar-sdk'
test('private bid registration keeps the opening and delivery secret in the encrypted backup',async()=>{
 const api=await calculator(readFileSync('web/opening.wasm'))
 const password='local-test-only-phrase'
 const {backup,publicRecord}=await prepareRegistration(api,{...ctx[0],password},30,password)
 assert.deepEqual(Object.keys(publicRecord),['sale','slot','account','bid','recipient'])
 assert.equal(JSON.parse(backup).format,'veil-reveal-v1')
 assert.match(publicRecord.bid,/^[0-9a-f]{64}$/)
 const record=await openBid(backup,password,ctx[0].sale,ctx[0].account)
 assert(record.deliveryKey)
 assert.equal(record.n,30)
 assert(!JSON.stringify(publicRecord).includes(record.salt))
})
test('only eligible invited accounts can prepare a funded private bid before close',()=>{
 const round={bidders:ctx.map(c=>c.account),notes:[],bids:[null,null],close:100n}
 const bond={asset:Asset.native().contractId(Networks.TESTNET),amount:1000000000n,returned:[false,false]}
 const vault={funded:true,reclaimed:false}
 const check=(r=round,v=vault,b=bond,id=ctx[0].account,t=99)=>eligibleBidder(r,v,b,id,t)
 assert.equal(check(),0)
 assert.throws(()=>check(round,vault,bond,ctx[0].account,100),/closed/)
 assert.throws(()=>check(round,vault,bond,'uninvited'),/invited/)
 assert.throws(()=>check({...round,bids:['occupied',null]}),/already/)
 assert.throws(()=>check(round,{funded:false}),/reserve/)
 assert.throws(()=>check(round,vault,{...bond,amount:1n}),/bond/)
})
import {deliveryKeys,sealSubmission,openSubmission,deliveryNonce} from '../web/allocation.mjs'
import {processSubmissions} from './coordinator.mjs'
test('two encrypted submissions return verified allocations with no plaintext handoff',async()=>{
 const api=await calculator(readFileSync('web/opening.wasm'))
 const key=await deliveryKeys(),password='temporary-test-phrase'
 const deployment={sale:ctx[0].sale,prover:key.recipient}
 const entries=[],files=[]
 for(const i of [0,1]){
  const e=await prepareRegistration(api,ctx[i],[90,60][i],password)
  entries.push(e)
  const file=await sealSubmission(api,ctx[i],e.publicRecord.bid,key.recipient,e.backup,password)
  assert.deepEqual(Object.keys(file),['version','sender','iv','data'])
  files.push(file)
 }
 const round={bidders:ctx.map(c=>c.account),bids:entries.map(e=>e.publicRecord.bid),notes:[]}
 const open=(file,id=ctx[0],secret=key.deliveryKey)=>openSubmission(api,id,round.bids[0],key.recipient,secret,file)
 await assert.rejects(open(files[1]))
 await assert.rejects(open(files[0],ctx[1]))
 await assert.rejects(open(files[0],ctx[0],(await deliveryKeys()).deliveryKey))
 await assert.rejects(open({...files[0],data:(files[0].data[0]==='A'?'B':'A')+files[0].data.slice(1)}))
 const record=await openBid(entries[0].backup,password,ctx[0].sale,ctx[0].account)
 assert.notEqual(await deliveryNonce(record.random,entries[1].publicRecord.recipient),record.salt)
 const batch=await load('batch')
 let notes
 const {replies}=await processSubmissions(api,deployment,round,key.deliveryKey,files,async(name,inputs)=>{
  assert.equal(name,'batch')
  const values=await batch.calculateWitness(inputs,true)
  notes=values.slice(3,5).map(n=>n.toString(16).padStart(64,'0'))
  return {signals:values.slice(1,8)}
 })
 const state={round:{...round,notes},vault:{funded:true,withdrawn:[0n,0n]}}
 for(const i of [0,1]){
  const {balance}=await recoverAllocation(api,ctx[i],state,entries[i].backup,password,JSON.stringify(replies[i]))
  assert.equal(balance.available,[600000000000000n,400000000000000n][i])
 }
})
