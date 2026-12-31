import {generateKeyPairSync,privateDecrypt} from 'node:crypto'
import {readExchange,filename} from "../web/order-file.mjs"
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs'
import {Address,Contract,Operation,StrKey} from '@stellar/stellar-sdk'
import assert from 'node:assert/strict'
import {poolScopes} from '../web/pool-batch.mjs'
import {pool,asset,deposit,orderHash,hex} from '../web/pool-order.mjs'
import {quote} from '../web/math.mjs'
const dir=process.env.BIDLOOM_JOB?process.env.BIDLOOM_JOB+'/':'privacy/target/'
const wasm=readFileSync('privacy/target/zk/order_js/order.wasm')
const now=()=>Math.floor(Date.now()/1000)
export async function walletRound({stage,accounts,state,identity,derive,save,send,info,market,digest,spec,server}){
 const wallet=process.argv[3]
 assert(StrKey.isValidEd25519PublicKey(wallet)&&!accounts.includes(wallet))
 const traders=[...accounts.slice(0,3),wallet]
 const {address,salt,executor}=identity('wallet-buy-v1')
 const target=new Contract(executor)
 const op=(name,args)=>target.call(name,...spec.funcArgsToScVals(name,args))
 const passphrase=derive('wallet-buy-v1/key')
 const sizes=[500000n,1000000n,1500000n]
 const nonce=sizes.map((_,i)=>BigInt('0x'+hex(derive('wallet-buy-v1/'+i).subarray(0,31))))
 if(!state.walletBuy){
  assert.equal(stage,'wallet-open')
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem',cipher:'aes-256-cbc',passphrase}})
  const {x,y}=await info(market)
  const minimum=sizes.map(n=>String(quote(x,y,5000000n)*n*995n/5000000000n))
  state.walletBuy={executor,accounts:traders,close:now()+(process.env.BIDLOOM_JOB?240:43200),deadline:now()+82800,publicKey:publicKey.toString('base64'),privateKey,minimum}
  save()
 }
 const s=state.walletBuy
 assert.deepEqual(s.accounts,traders);assert.equal(s.executor,executor)
 const close=BigInt(s.close),deadline=BigInt(s.deadline)
 const terms={executor,pool,asset,buy:true,round:1n,accounts:traders,deadline}
 const scopes=await poolScopes(terms)
 const minimum=s.minimum.map(BigInt)
 const orders=await Promise.all(sizes.map((n,i)=>orderHash(wasm,scopes[i],n,minimum[i],nonce[i])))
 const read=async()=>{
  const b=await info(target)
  assert.deepEqual(b.traders,traders)
  assert(b.buy&&b.deposit===deposit&&b.close===close&&b.deadline===deadline)
  return b
 }
 const publish=claim=>{
  const path=dir+'wallet-invite.json'
  writeFileSync(path+'.tmp',JSON.stringify({accounts:traders,executor,close:s.close,deadline:s.deadline,publicKey:s.publicKey,claim}))
  renameSync(path+'.tmp',path)
  const file=dir+filename
  const data=existsSync(file)?readExchange(JSON.parse(readFileSync(file))):{version:'veil-wallet-order-v1',records:[]}
  if(data.invite)assert.equal(data.invite.executor,executor)
  data.invite=JSON.parse(readFileSync(path))
  writeFileSync(file+'.tmp',JSON.stringify(data))
  renameSync(file+'.tmp',file)
 }
 if(stage==='wallet-open'){
  assert(now()<s.close)
  await send('walletDeploy',0,[Operation.createCustomContract({address,salt,wasmHash:digest,constructorArgs:spec.funcArgsToScVals('__constructor',{traders,buy:true,deposit,close,deadline})})])
 }
 const {entries}=await server.getLedgerEntries(target.getFootprint())
 assert(entries[0].val.contractData().val().instance().executable().wasmHash().equals(digest))
 let b=await read()
 if(stage==='wallet-open'){
  for(let i=0;i<3;i++)if(!b.orders[i])await send('walletRegister'+i,i,[op('register',{slot:i,order:Buffer.from(orders[i],'hex')})])
  b=await read()
  assert(orders.every((o,i)=>hex(b.orders[i])===o))
  publish()
 }
 console.log(executor,'registered',b.orders.map(Boolean),'paid',b.paid,'close',new Date(s.close*1000).toISOString())
 if(stage!=='wallet-settle')return
 assert(now()>=s.close,'Registration still open')
 if(!b.notes.length&&(now()>s.deadline||!b.orders.every(Boolean))){
  for(let i=0;i<4;i++)if(b.orders[i]&&!b.paid[i])await send('walletRefund'+i,0,[op('refund',{slot:i})])
  assert.equal((await read()).input_left,0n)
  return
 }
 const order=hex(b.orders[3]),path=dir+'order-'+order+'.enc'
 const encrypted=existsSync(path)?readFileSync(path,'utf8'):readExchange(JSON.parse(readFileSync(dir+filename))).records.find(r=>r.order===order)?.encrypted
 if(!encrypted)throw Error('Missing encrypted order in Veil-Order.json')
 const opened=privateDecrypt({key:s.privateKey,passphrase,oaepHash:'sha256'},Buffer.from(encrypted,'base64')).toString().split('|').map(BigInt)
 if(opened.length!==4||opened[0]!==scopes[3]||opened[1]<100000n||opened[1]>deposit)throw Error('Order scope or amount mismatch')
 sizes.push(opened[1]);minimum.push(opened[2]);nonce.push(opened[3])
 const {makeProofs}=await import('./trade-proofs.mjs')
 const reserves=b.notes.length?{x:BigInt(s.x),y:BigInt(s.y)}:await info(market)
 const proof=await makeProofs({...terms,sizes,minimum,executionTime:b.notes.length?BigInt(s.provedAt):undefined},reserves,nonce)
 if(!proof.orders.every((o,i)=>o.equals(b.orders[i])))throw Error('Order mismatch')
 if(!b.notes.length){
  s.provedAt=now();s.x=String(reserves.x);s.y=String(reserves.y);save()
  await send('walletExecute',0,[op('execute',proof.exec)])
  b=await read()
 }
 assert(proof.exec.notes.every((note,i)=>note.equals(b.notes[i])))
 const c=proof.claims[3]
 publish({amount:String(c.amount),refund:String(c.refund),proof:Object.fromEntries(Object.entries(c.proof).map(([k,v])=>[k,hex(v)]))})
 for(let i=0;i<3;i++)if(!b.paid[i])await send('walletRedeem'+i,i,[op('redeem',proof.claims[i])])
 console.log('Wallet claim ready. Paid:',(await read()).paid)
}
