import {Address,Contract,Keypair,Networks,Operation,StrKey,TransactionBuilder,hash,nativeToScVal,rpc,scValToNative,xdr} from '@stellar/stellar-sdk'
import {readFileSync,writeFileSync,existsSync,renameSync,mkdirSync} from 'node:fs'
import {createHmac,randomInt} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {auctionClient} from './auction-client.mjs'
import {ledgerRead} from '../web/ledger.mjs'
import {claimsHash,tokenHash} from '../web/claims.mjs'
import {calculator} from '../web/recovery.mjs'
import {deliveryKeys,sealSubmission,openSubmission} from '../web/allocation.mjs'
import {prepareRegistration,readPrivateRound} from '../web/registration.mjs'
import {saveBid,openBid} from '../web/backup.mjs'
const localRun=process.env.BIDLOOM_JOB
const version=Number(process.argv[3]||1)
assert([1,2].includes(version))
const suffix=version===1?'':'-'+version
const net=Networks.TESTNET,stage=process.argv[2],path=localRun?localRun+'/auction':'privacy/target/invited-v'+version
const bytes=Buffer.from(readFileSync(0,'utf8').trim(),'base64')
assert.equal(bytes.length,64)
const key=Keypair.fromRawEd25519Seed(bytes.subarray(0,32)),sponsor=key.publicKey()
if(!localRun)assert.equal(sponsor,process.env.VEIL_SPONSOR)
const bidders=[localRun?process.argv[4]:process.env.VEIL_BIDDER,sponsor]
const address=new Address(sponsor)
const derive=label=>createHmac('sha256',bytes.subarray(32)).update('veil-invited-v1/'+label).digest()
function target(label){
 const salt=derive(label)
 const contractIdPreimage=xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({address:address.toScAddress(),salt}))
 const preimage=xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({networkId:hash(Buffer.from(net)),contractIdPreimage}))
 return [StrKey.encodeContract(hash(preimage.toXDR())),salt]
}
const [sale,salt]=target('sale'+suffix),[token,tokenSalt]=target('token')
const code=readFileSync('privacy/target/claims.wasm')
assert.equal(hash(code).toString('hex'),claimsHash)
const client=await auctionClient(code,sale)
const state=existsSync(path+'.json')?JSON.parse(readFileSync(path+'.json')):{sale,token,bidders,tx:{}}
assert.deepEqual([state.sale,state.token,state.bidders],[sale,token,bidders])
function save(){writeFileSync(path+'.tmp',JSON.stringify(state,null,2));renameSync(path+'.tmp',path+'.json')}
const password=derive('private'+suffix).toString('hex')
const context={sale,slot:1,account:sponsor}
const api=await calculator(readFileSync('web/opening.wasm'))
if(stage==='prepare'&&!existsSync(path+'.encrypted')){
 const {recipient,deliveryKey}=await deliveryKeys()
 const prepared=await prepareRegistration(api,context,randomInt(1,101),password)
 const bid=prepared.publicRecord.bid
 const file=await sealSubmission(api,context,bid,recipient,prepared.backup,password)
 const encrypted=await saveBid({id:sale,who:sponsor,n:1,salt:derive('record').toString('hex'),recipient,deliveryKey,prepared,file},password)
 writeFileSync(path+'.encrypted',encrypted,{flag:'wx'})
}
const local=await openBid(readFileSync(path+'.encrypted','utf8'),password,sale,sponsor)
const bid=local.prepared.publicRecord.bid
await openSubmission(api,context,bid,local.recipient,local.deliveryKey,local.file)
const mailbox=localRun?localRun+'/mail':'privacy/target/mail/'+sale
const deployment={sale,token,prover:local.recipient}
if(stage==='prepare'){save();console.log('Verified encrypted bidder and coordinator records',sale,token);process.exit(0)}
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000})
server.httpClient.defaults.adapter='fetch'
async function retry(fn){
 for(let i=0;;i++)try{return await fn()}catch(e){if(i>=2)throw e;await wait(1000)}
}
const addr=id=>new Address(id).toScVal()
const str=s=>nativeToScVal(s,{type:'string'})
const balance=(id,target=null)=>retry(()=>ledgerRead(server,target,target?'holding':'balance',addr(id)))
const reserve=new Contract(token)
async function send(name,operation){
 if(state.tx[name]?.ledger)return
 assert(stage!=='verify','Verification cannot sign or send')
 if(!state.tx[name]){
  const account=await retry(()=>server.getAccount(sponsor))
  const base=new TransactionBuilder(account,{networkPassphrase:net,fee:'1000'}).addOperation(operation).setTimeout(180).build()
  let tx=await retry(()=>server.prepareTransaction(base))
  assert.equal(tx.source,sponsor)
  assert.equal(tx.operations.length,1)
  assert.deepEqual(tx.operations[0].func.toXDR(),base.operations[0].func.toXDR())
  if(BigInt(tx.fee)>0xffffffffn){
   tx.tx.fee(1000)
   const inner=TransactionBuilder.fromXDR(tx.toEnvelope().toXDR('base64'),net)
   inner.sign(key)
   tx=TransactionBuilder.buildFeeBumpTransaction(sponsor,'1000',inner,net)
  }
  const fee=BigInt(tx.fee)
  console.log(name,'maximum fee in test XLM',Number(fee)/1e7)
  assert(fee>0n&&fee<(name==='token'?65000000000n:1000000000n))
  assert(await balance(sponsor)>fee+2500000000n)
  tx.sign(key)
  state.tx[name]={hash:tx.hash().toString('hex')}
  save()
  const res=await retry(()=>server.sendTransaction(tx))
  assert(['PENDING','DUPLICATE'].includes(res.status),res.status)
 }
 const entry=state.tx[name]
 for(let i=0;i<35;i++){
  const r=await retry(()=>server.getTransaction(entry.hash))
  if(r.status==='FAILED')throw Error(name+' failed')
  if(r.status==='SUCCESS'){
   if(name==='token'||name==='deploy')assert.equal(String(scValToNative(r.returnValue)),name==='token'?token:sale)
   entry.ledger=r.ledger
   entry.fee=r.resultXdr.feeCharged().toString()
   save()
   console.log(name,'verified',entry.ledger,entry.hash)
   return
  }
  await wait(2000)
 }
 throw Error('Pending '+name)
}
async function main(){
 assert.equal((await retry(()=>server.getNetwork())).passphrase,net)
 const codes=await retry(()=>server.getLedgerEntries(...[claimsHash,tokenHash].map(h=>xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({hash:Buffer.from(h,'hex')})))))
 assert.equal(codes.entries.length,2)
 if(localRun&&stage==='token'&&!state.tx.token){
  const response=await fetch('https://friendbot.stellar.org/?addr='+sponsor,{signal:AbortSignal.timeout(35000)})
  if(!response.ok)await server.getAccount(sponsor)
  await retry(()=>server.getAccount(sponsor))
 }
 console.log('Confirmed both WASM entries. Disposable balance',Number(await balance(sponsor))/1e7)
 if(stage==='recover'){
  const read=()=>retry(()=>readPrivateRound(server,deployment))
  const {round,vault,bond}=await read()
  assert.deepEqual(round.bidders,bidders)
  assert.equal(vault.sponsor,sponsor)
  assert(round.expiry<=BigInt(Math.floor(Date.now()/1000))&&!round.notes.length)
  assert(round.bids[0]===null&&round.bids[1]===bid)
  if(!bond.returned[1])await send('refund',client.refund(1))
  const check=await read()
  assert(check.round.cancelled&&check.bond.returned[1])
  if(!check.vault.reclaimed)await send('reclaim',client.reclaim())
  const end=await read()
  assert(end.vault.reclaimed&&end.locked===0n)
  assert.equal(await balance(sponsor,reserve),10000000000000000n)
  console.log('Cancellation, 100 XLM refund and reserve recovery verified')
 }
 if(['receive','prove','settle'].includes(stage)||(stage==='status'&&state.tx.deploy?.ledger)){
  const {round,vault,bond}=await retry(()=>readPrivateRound(server,deployment))
  assert.deepEqual(round.bidders,bidders)
  assert.equal(vault.sponsor,sponsor)
  assert.equal(round.close,BigInt(state.close))
  assert.equal(round.expiry,BigInt(state.expiry))
  console.log('Registered bids',round.bids.map(Boolean),'settled',!!round.notes.length,'bonds returned',bond.returned)
  if(stage==='receive'||stage==='prove'){
   assert(!round.cancelled&&!round.notes.length&&round.bids.every(Boolean)&&round.bids[1]===bid)
   const name='submission-'+sale.slice(-8)+'-0.json'
   const raw=readFileSync(existsSync(path+'-'+name)?path+'-'+name:mailbox+'.in','utf8')
   assert(raw.length<=2048)
   const envelope=JSON.parse(raw)
   assert.deepEqual(Object.keys(envelope).sort(),['data','iv','sender','version'])
   const ctx={sale,slot:0,account:bidders[0]}
   await openSubmission(api,ctx,round.bids[0],local.recipient,local.deliveryKey,envelope)
   console.log('Encrypted submission matches the invited account and live commitment')
   if(stage==='prove'){
    const {coordinate}=await import('./coordinator.mjs')
    const {packet,replies}=await coordinate(server,deployment,local.deliveryKey,[envelope,local.file])
    await client.settle({...round,bids:round.bids.map(h=>Buffer.from(h,'hex'))},packet)
    const output=path+'.settlement.json'
    writeFileSync(output+'.tmp',JSON.stringify({sale,packet:Buffer.from(packet).toString('base64'),replies}))
    renameSync(output+'.tmp',output)
    mkdirSync('privacy/target/mail',{recursive:true})
    writeFileSync(mailbox+'.ready','verified')
    console.log('Proof verified locally. Two encrypted allocation replies saved.')
    process.exit(0)
   }
  }
  if(stage==='settle'){
   const now=BigInt(Math.floor(Date.now()/1000))
   if(!round.notes.length)assert(now>=round.close&&now<round.expiry,'Outside settlement window')
   assert(vault.funded&&!round.cancelled&&round.bids[1]===bid&&round.bids[0])
   const output=JSON.parse(readFileSync(path+'.settlement.json'))
   assert(output.sale===sale&&output.replies.length===2)
   const packet=Buffer.from(output.packet,'base64')
   assert.equal(packet.length,1440)
   const {verifyProof}=await import('../web/verify-claims.mjs')
   const signals=Array.from({length:7},(_,i)=>BigInt('0x'+packet.subarray(1216+32*i,1248+32*i).toString('hex')))
   verifyProof('batch',{a:packet.subarray(960,1024),b:packet.subarray(1024,1152),c:packet.subarray(1152,1216)},signals)
   if(!round.notes.length){
    assert(!vault.reclaimed)
    const op=await client.settle({...round,bids:round.bids.map(h=>Buffer.from(h,'hex'))},packet)
    await send('settle',op)
   }
   const end=await retry(()=>readPrivateRound(server,deployment))
   assert.deepEqual(end.round.notes,[1280,1312].map(i=>packet.subarray(i,i+32).toString('hex')))
   assert.equal(end.round.raised,packet.readBigUInt64BE(1368))
   writeFileSync(path+'-allocation-'+sale.slice(-8)+'-0.json',JSON.stringify(output.replies[0]))
   mkdirSync('privacy/target/mail',{recursive:true})
   writeFileSync(mailbox+'.out',JSON.stringify(output.replies[0]))
   console.log('Settlement verified. Encrypted allocation ready.')
  }
 }
 if(stage==='token'){
  assert.equal(version,1)
  await send('token',Operation.createCustomContract({address,salt:tokenSalt,wasmHash:Buffer.from(tokenHash,'hex'),constructorArgs:[addr(sponsor),str('Veil Claims Test'),str('VCLM')]}))
  assert.equal(hash(await retry(()=>server.getContractWasmByContractId(token))).toString('hex'),tokenHash)
  assert.equal(await balance(sponsor,reserve),10000000000000000n)
  console.log('Inventory verified')
 }
 if(stage==='open'||stage==='verify'){
  if(version===2&&!state.tx.deploy){
   const prior=JSON.parse(readFileSync('privacy/target/invited-v1.json'))
   assert.equal(prior.sale,target('sale')[0])
   assert.equal(prior.token,token)
   const old=await retry(()=>readPrivateRound(server,prior))
   assert.deepEqual(old.round.bidders,bidders)
   assert(old.round.cancelled&&old.bond.returned[1]&&old.vault.reclaimed&&old.locked===0n&&old.vault.sponsor===sponsor)
   assert.equal(await balance(sponsor,reserve),10000000000000000n)
   state.tx.token=prior.tx.token
  }
  if(stage==='verify')assert(['token','deploy','fund','bid'].every(k=>state.tx[k]?.ledger))
  assert(state.tx.token?.ledger)
  assert(await balance(bidders[0])>(localRun?1000000000n:2000000000n))
  if(!state.tx.deploy){
   const now=Math.floor(Date.now()/1000)
   state.close=now+(localRun?300:12*3600)
   state.expiry=now+23*3600
   save()
  }
  await send('deploy',Operation.createCustomContract({address,salt,wasmHash:hash(code),constructorArgs:client.constructorArgs(...bidders,BigInt(state.close),BigInt(state.expiry),token,sponsor)}))
  const read=()=>retry(()=>readPrivateRound(server,deployment))
  const {round,vault}=await read()
  assert.deepEqual(round.bidders,bidders)
  assert.equal(round.close,BigInt(state.close))
  assert.equal(round.expiry,BigInt(state.expiry))
  assert.equal(vault.sponsor,sponsor)
  assert(Date.now()<state.close*1000)
  await send('fund',client.fund())
  assert.equal((await read()).locked,1000000000000000n)
  await send('bid',client.register(1,bid))
  const verified=await read()
  assert.equal(verified.round.bids[1],bid)
  const result=await retry(()=>server.getTransaction(state.tx.bid.hash))
  assert.equal(result.status,'SUCCESS')
  const event=result.events.contractEventsXdr.flat().find(e=>scValToNative(e.body().v0().topics()[0])==='transfer')
  assert.equal(Address.contract(event.contractId()).toString(),verified.bond.asset)
  assert.deepEqual(event.body().v0().topics().map(v=>scValToNative(v)),['transfer',sponsor,sale,'native'])
  assert.equal(scValToNative(event.body().v0().data()),verified.bond.amount)
  if(localRun)writeFileSync(localRun+'/invite.json',JSON.stringify(deployment))
  else writeFileSync('web/invitation.mjs','export const invitation=Object.freeze('+JSON.stringify(deployment,null,2)+')\n')
  console.log('Invitation ready',sale,new Date(state.close*1000).toISOString())
 }
}
main().catch(e=>{console.error(e.message?.slice(0,180),e.stack?.split('\n').filter(l=>l.includes('invited.mjs')).slice(-2));process.exitCode=1})
