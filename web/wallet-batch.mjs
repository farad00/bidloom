import {loadExchange,saveExchange} from './order-file.mjs'
import {Buffer} from 'buffer'
import {Asset,Address,nativeToScVal,Networks,TransactionBuilder,Contract} from '@stellar/stellar-sdk'
import {ledgerRead} from './ledger.mjs'
import {pool,inspect,operation,orderHash,orderMinimum,encryptOrder} from './pool-order.mjs'
import {parseAmount,format} from './math.mjs'

export function walletBatch({form,child,server,who,connect,network,getAddress,signTransaction,run,session}){
 const portable=!session&&new URLSearchParams(location.search).get('pooled')==='1'
 if(!session&&!portable&&location.origin!=='http://localhost:4218')return
 let handle
 const panel=child(form,'details',null,'batchLookup')
 panel.open=true
 child(panel,'summary','Join a pooled buy')
 const content=child(panel,'div',null)
 if(!session)child(content,'small',session?'Your pooled order is separate from public trades.':'Invitation only · 0.2 test XLM deposit plus fees. Use this section for the pooled order. The Buy and Sell form above is public.')
 const status=child(content,'small','')
 status.setAttribute('role','status')
 const body=child(content,'div',null)
 if(portable)child(content,'small','Open Veil-Order.json in desktop Chrome. The invitation stays on this device. Before signing, allow Veil to save the encrypted order to that file.')
 const refresh=child(content,'button',who?(portable?'Open Veil-Order.json':'Check batch'):'Connect invited wallet')
 refresh.onclick=()=>who?run(load):connect()
 const button=(text,fn)=>child(body,'button',text).onclick=()=>run(async()=>{
  try{await fn()}catch(e){status.textContent=e.message;body.replaceChildren()}
 })
 if(session)void load()
 async function load(){
  body.replaceChildren()
  status.textContent='Checking Testnet…'
  try{
   let invite
   if(portable){
    if(!window.showOpenFilePicker)throw Error('Open this link in desktop Chrome or Edge.')
    if(!handle)[handle]=await window.showOpenFilePicker({types:[{description:'Veil order',accept:{'application/json':['.json']}}]})
    invite=(await loadExchange(handle)).invite
   }else{
   const response=await fetch(session?session+'/status':'/batch',{cache:'no-store',headers:{'X-Veil':'1'}}).catch(()=>{throw Error('The local preview stopped. The invitation could not be loaded.')})
   if(!response.ok)throw Error('No open invitation on this device.')
   const data=await response.json()
   invite=session?data.invite:data
   }
   const ctx=await inspect(server,invite,who)
   const {b,scope,action}=ctx
   status.textContent=action+' · '+b.orders.filter(Boolean).length+'/4 orders · '+who.slice(-6)
   const line=s=>child(body,'small',s)
   if(!session)line('Registration closes '+new Date(Number(b.close)*1000).toLocaleString()+'. Settlement deadline '+new Date(Number(b.deadline)*1000).toLocaleString()+'.')
   const link=child(body,'a','View contract ↗')
   link.href='https://stellar.expert/explorer/testnet/contract/'+invite.executor
   link.target='_blank';link.rel='noopener noreferrer'
   if(action==='Waiting')line('Check again after close. If settlement expires, reclaim the deposit here.')
   if(action==='Refund')button('Reclaim 0.2 test XLM',()=>sign(invite,action))
   if(action==='Redeem'&&!invite.claim)return line('Claim proof pending. Check batch again shortly.')
   if(action==='Redeem'){
    operation(ctx,action,invite.claim)
    button('Claim '+format(BigInt(invite.claim.amount))+' VORB + '+format(BigInt(invite.claim.refund))+' XLM',()=>sign(invite,action,invite.claim))
   }
   if(action!=='Register')return
   if(!b.orders.slice(0,3).every(Boolean))return line('Waiting for the other three deposits.')
   if(!session)line('Lock 0.2 test XLM plus fees. Unspent XLM returns at claim. The coordinator sees your order. Your wallet, refund and payout are public.')
   const input=child(body,'input',null)
   input.placeholder='0.01 to 0.2 XLM';input.inputMode='decimal';input.setAttribute('aria-label','Pooled buy amount in XLM')
   button('Review pooled buy',async()=>{
    const size=parseAmount(input.value)
    const {x,y}=await ledgerRead(server,new Contract(pool),'info')
    const minimum=orderMinimum(x,y,size)
    const nonce=BigInt('0x'+Buffer.from(crypto.getRandomValues(new Uint8Array(31))).toString('hex'))
    const response=await fetch('./order.wasm')
    if(!response.ok)throw Error('Order calculator unavailable. Nothing signed.')
    const wasm=await response.arrayBuffer()
    const order=await orderHash(wasm,scope,size,minimum,nonce)
    const encrypted=await encryptOrder(invite.publicKey,scope,size,minimum,nonce)
    body.replaceChildren()
    line('Spend '+format(size)+' XLM for at least '+format(minimum)+' VORB. Lock 0.2 test XLM plus fees. The coordinator can read your order. Refunds are public.')
    button('Save encrypted order and sign',async()=>{
     if(portable)await saveExchange(handle,invite,order,encrypted)
     else{
     const response=await fetch(session?session+'/order':'/order',{method:'POST',headers:{'X-Veil':'1','Content-Type':'application/json'},body:JSON.stringify({order,encrypted,executor:invite.executor})})
     if(!response.ok)throw Error('Could not save the encrypted order. Nothing signed.')
     }
     await sign(invite,action,order)
    })
   })
  }catch(e){handle=null;status.textContent=e.name==="AbortError"?"File selection cancelled.":e.message==="Failed to fetch"?"Stellar Testnet did not respond. Try again.":e.message}
 }
 async function sign(invite,action,arg){
  await network()
  if((await getAddress()).address!==who)throw Error('Account changed. Reconnect.')
  const ctx=await inspect(server,invite,who)
  const op=operation(ctx,action,arg)
  const networkPassphrase=Networks.TESTNET
  const tx=new TransactionBuilder(await server.getAccount(who),{networkPassphrase,fee:'1000'}).addOperation(op).setTimeout(90).build()
  const ready=await server.prepareTransaction(tx)
  const [actual]=ready.operations
  const transfer=new Contract(Asset.native().contractId(networkPassphrase)).call('transfer',new Address(who).toScVal(),new Address(invite.executor).toScVal(),nativeToScVal(2000000n,{type:'i128'}))
  const expected=tx.operations[0].func.invokeContract().toXDR()
  const valid=a=>{
   const root=a.rootInvocation(),subs=root.subInvocations()
   if(a.credentials().switch().name!=='sorobanCredentialsSourceAccount'||!root.function().contractFn().toXDR().equals(expected))return false
   if(action!=='Register')return subs.length===0
   return subs.length===1&&!subs[0].subInvocations().length&&subs[0].function().contractFn().toXDR().equals(transfer.body().invokeHostFunctionOp().hostFunction().invokeContract().toXDR())
  }
  if(ready.source!==who||ready.operations.length!==1||actual.source||!actual.func.toXDR().equals(tx.operations[0].func.toXDR())||BigInt(ready.fee)>1000000n||actual.auth.length!==(action==='Refund'?0:1)||!actual.auth.every(valid))throw Error('Unexpected authorization or fee. Signing stopped.')
  status.textContent='Review in Varial. Maximum fee '+format(BigInt(ready.fee))+' test XLM.'
  const result=await signTransaction(ready.toXDR(),{networkPassphrase,address:who})
  if(!result.signedTxXdr)throw Error('No signature received.')
  const signed=TransactionBuilder.fromXDR(result.signedTxXdr,networkPassphrase)
  if(!signed.hash().equals(ready.hash()))throw Error('Transaction changed.')
  body.replaceChildren()
  const hash=signed.hash().toString('hex')
  status.textContent='Checking '+hash
  const sent=await server.sendTransaction(signed)
  if(!['PENDING','DUPLICATE'].includes(sent.status))throw Error('Submission returned '+sent.status+'. Check batch before retrying.')
  for(let i=0;i<20;i++){
   await new Promise(resolve=>setTimeout(resolve,1800))
   const r=await server.getTransaction(hash)
   if(r.status==='FAILED')throw Error('Transaction failed. Check batch before retrying.')
   if(r.status==='SUCCESS'){await load();return}
  }
  status.textContent='Pending. Check batch again before retrying. '+hash
 }
}
