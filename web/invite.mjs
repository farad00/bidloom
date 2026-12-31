import {rememberBid,savedBid,backupSource,saveAndCheck,readBackup} from './bid-device.mjs'
import {Contract,Keypair,Networks,TransactionBuilder,nativeToScVal} from '@stellar/stellar-sdk'
import {Buffer} from 'buffer'
import {readPrivateRound,registrationContext,prepareRegistration,registrationOperation} from './registration.mjs'
import {sealSubmission} from './allocation.mjs'
import {loadCalculator} from './recovery.mjs'
import {recoveryForm} from './private-round.mjs'
import {operationLabel,withdraw} from './withdraw.mjs'
import {confirmedWithdrawal,carryBalance} from './withdraw-receipt.mjs'

function download(file,text){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([text],{type:'application/json'}))
 link.download=file
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),5000)
}
const hashOf=tx=>Buffer.from(tx.hash()).toString('hex')
const networkPassphrase=Networks.TESTNET
export function checkedSignature(prepared,account,signedXdr){
 const signed=TransactionBuilder.fromXDR(signedXdr,networkPassphrase)
 if(signed.source!==account||signed.operations.length!==1||signed.operations[0].source||
    hashOf(signed)!==hashOf(prepared)||!signed.signatures.some(s=>Keypair.fromPublicKey(account).verify(signed.hash(),s.signature())))
  throw Error('Unexpected transaction returned by wallet.')
 return signed
}
export async function submitPrivate(server,wallet,account,op,note,storageKey){
 if(localStorage.getItem(storageKey))throw Error('Check the pending transaction first.')
 const tx=new TransactionBuilder(await server.getAccount(account),{fee:'1000',networkPassphrase})
  .addOperation(op).setTimeout(120).build()
 const prepared=await server.prepareTransaction(tx)
 if(prepared.source!==account||prepared.operations.length!==1||
    !Buffer.from(prepared.operations[0].func.toXDR()).equals(Buffer.from(tx.operations[0].func.toXDR())))throw Error('Unexpected contract call.')
 await wallet.check(account)
 const fee=BigInt(prepared.fee)
 if(fee>1000000000n)throw Error('Network fee exceeds 100 test XLM. Try again later.')
 const cost=(Number(fee)/1e7).toFixed(7)
 if(!globalThis.confirm('Stellar Testnet only. '+operationLabel(op)+'. Maximum fee '+cost+' test XLM. Continue to Varial?'))throw Error('Signature request cancelled.')
 await wallet.check(account)
 note('Check the network fee and contract in Varial before signing.')
 const result=await wallet.sign(prepared.toXDR(),{address:account,networkPassphrase})
 if(result.error||!result.signedTxXdr)throw Error('No signature received.')
 const signed=checkedSignature(prepared,account,result.signedTxXdr)
 const hash=hashOf(signed)
 await wallet.check(account)
 localStorage.setItem(storageKey,JSON.stringify({hash,expires:Number(prepared.timeBounds.maxTime)}))
 const response=await server.sendTransaction(signed)
 if(!['PENDING','DUPLICATE'].includes(response.status)){
  localStorage.removeItem(storageKey)
  throw Error('Stellar returned '+response.status+'. Refresh before retrying.')
 }
}

export async function invitePage({root,child,server,wallet,owner,note,run,refresh,deployment,onWithdrawal}){
 const panel=child(root,'section',null,'volumePanel privatePanel')
 if(!deployment?.mailbox)child(panel,'h3','Private bidding')
 if(!deployment){
  child(panel,'p','No new Testnet round is open.')
  child(panel,'a','View the settled VCLM round').href='#private'
  note('Waiting for a funded round.')
  return
 }
 const {sale,prover}=deployment
 const state=await readPrivateRound(server,deployment)
 const {round,bond,vault}=state
 const now=BigInt(Math.floor(Date.now()/1000))
 const closed=now>=round.close
 const settled=round.notes.length===2
 const cancelled=round.cancelled
 const slot=round.bidders.indexOf(owner)
 const button=(title,fn)=>{child(panel,'button',title).onclick=()=>run(fn)}
 const link=child(panel,'a','Contract '+sale.slice(0,6)+'…'+sale.slice(-8))
 link.href='https://stellar.expert/explorer/testnet/contract/'+sale
 link.target='_blank'
 link.rel='noopener noreferrer'
 const steps=child(panel,'ol',null,'inviteSteps')
 const phase=settled?2:round.bids.every(Boolean)||closed?1:0
 for(const [i,title] of ['Register','Settle','Withdraw'].entries()){
  const item=child(steps,'li',title)
  if(i<phase&&!cancelled)item.dataset.done='true'
  if(i===phase&&!cancelled)item.setAttribute('aria-current','step')
 }
 if(!deployment.mailbox)child(panel,'p','Two invited accounts. Each bid locks 100 test XLM until settlement or cancellation. The prover sees both bids. Wallets, deposits and withdrawals are public.')
 if(!deployment.mailbox)child(panel,'p','Bidding closes '+new Date(Number(round.close)*1000).toLocaleString()+'. Settlement deadline '+new Date(Number(round.expiry)*1000).toLocaleString()+'.')
 const ended=cancelled||(!settled&&(now>=round.expiry||(closed&&round.bids.some(b=>!b))))
 if(!deployment.mailbox&&!ended&&!settled){
  const timer=child(panel,'strong',null,'inviteTimer')
  function tick(){
   if(!timer.isConnected)return
   const t=Math.floor(Date.now()/1000),left=Number(closed?round.expiry:round.close)-t
   timer.textContent=left<=0?'Refresh to check the next phase.':(closed?'Settlement ends in ':'Bidding ends in ')+[Math.floor(left/3600),Math.floor(left/60)%60,left%60].map(n=>String(n).padStart(2,'0')).join(':')
   if(left>0)setTimeout(tick,1000)
  }
  tick()
 }
 if(!deployment.mailbox)note(cancelled?'Cancelled':settled?'Settled':ended?'Expired':closed?'Bidding closed':'Invitations only')
 if(ended){
  const due=round.bids.filter((b,i)=>b&&!bond.returned[i]).length
  child(panel,'p',due?'Bidding ended. Registered bidders can now reclaim their bonds.':'This round ended. No bonds remain locked.')
  button('Check for a new invitation',async()=>location.reload())
 }else if(!settled&&!deployment.mailbox){
  child(panel,'p',round.bids.filter(Boolean).length+' of 2 bids registered on Stellar Testnet.')
 }
 if(!owner)return button('Connect Varial',async()=>{if(await wallet.connect())await refresh()})
 if(slot<0)return child(panel,'p','This wallet is not invited.')
 const context={sale,slot,account:owner}
 const storageKey=['veil.private',sale,owner,'pending'].join('.')
 const pending=JSON.parse(localStorage.getItem(storageKey)||'null')
 const receiptKey=storageKey+'.withdrawal'
 let receipt
 if(pending){
  const result=await server.getTransaction(pending.hash)
  if(onWithdrawal)receipt=confirmedWithdrawal(result,pending.hash,context)
  if(receipt){
   try{sessionStorage.setItem(receiptKey,receipt.hash)}catch{}
  }else{
   const link=child(panel,'a','Check transaction on Stellar Expert')
   link.href='https://stellar.expert/explorer/testnet/tx/'+pending.hash
   link.target='_blank'
   link.rel='noopener noreferrer'
  }
  if(result.status==='NOT_FOUND'&&Number(now)<pending.expires+60)return note('Awaiting confirmation. Refresh to check again.')
  if(!['SUCCESS','FAILED','NOT_FOUND'].includes(result.status))return note('Awaiting transaction status.')
  localStorage.removeItem(storageKey)
  note(result.status==='SUCCESS'?'Transaction confirmed.':result.status==='FAILED'?'Transaction failed.':'Transaction expired or unavailable. Check the ledger before retrying.')
 }
 if(onWithdrawal&&settled&&(receipt||(!pending&&vault.withdrawn[slot]>0n))){
  if(!receipt){
   try{
    const hash=sessionStorage.getItem(receiptKey)
    if(/^[a-f0-9]{64}$/.test(hash))receipt=confirmedWithdrawal(await server.getTransaction(hash),hash,context)
   }catch{} // The public ledger total remains available when RPC history expires.
  }
  if(!panel.isConnected)return
  onWithdrawal({receipt,total:vault.withdrawn[slot],sale,account:owner,fresh:!!pending})
 }
 const send=async (op,afterConfirmation)=>{
  await submitPrivate(server,wallet,owner,op,note,storageKey)
  note('Submitted to Stellar. Waiting for confirmation…')
  const record=JSON.parse(localStorage.getItem(storageKey)||'null')
  if(record){
   for(let n=0;n<8;n++){
    await new Promise(resolve=>setTimeout(resolve,1800))
    if(!panel.isConnected)return
    const status=(await server.getTransaction(record.hash)).status
    if(status==='SUCCESS'){await afterConfirmation?.(record.hash);break}
    if(status==='FAILED')break
   }
  }
  await refresh()
 }
 const bid=round.bids[slot]
 const local=slot===0&&location.origin==='http://localhost:4193'
 const delivery=(deployment.mailbox||'/delivery/')+sale
 const options={credentials:'omit',redirect:'error',cache:'no-store',headers:{'X-Veil':'1'}}
 if(bid){
  child(panel,'p',bond.returned[slot]?'Your 100 test XLM bond was returned.':'Your commitment is registered. Bond locked: 100 test XLM.')
  const refundable=cancelled||settled||now>=round.expiry||(closed&&round.bids.some(b=>!b))
  if(!bond.returned[slot]&&refundable)button('Return my 100 test XLM bond',()=>send(new Contract(sale).call('refund',nativeToScVal(slot,{type:'u32'}))))
  if(settled)return button(receipt||vault.withdrawn[slot]>0n?'Check remaining allocation':'Recover and withdraw VCLM',async()=>{
   if(root.querySelector('.privateFields'))return
   const api=await loadCalculator()
   const {recoverAllocation}=await import('./recovery.mjs')
   const section=child(root,'section',null,'volumePanel privatePanel')
   let reply
   if(local){
    try{
     const res=await fetch(delivery,options)
     if(res.ok&&res.headers.get('content-type')?.startsWith('application/json'))reply=await res.text()
    }catch{}
   }
   recoveryForm(section,child,state,slot,api,recoverAllocation,{sale,bidders:round.bidders},{
    reply,run,request:args=>withdraw({...args,api,server,deployment,note,
     send:op=>send(op,onWithdrawal?hash=>carryBalance(hash,args):undefined)})
   })
  })
  if(refundable)return
 }else if(closed||settled||cancelled||!vault.funded)return child(panel,'p','No bid was recorded for this wallet. No bond is due back.')
 let inbox
 if(bid&&local){
  try{
   const res=await fetch(delivery+'/status',options)
   if(res.ok)inbox=await res.json()
  }catch{}
  if(inbox?.ready||inbox?.received){
   child(panel,'strong',inbox.ready?'Proof verified locally':'Encrypted submission received')
   child(panel,'p',inbox.ready?(closed?'Waiting for the coordinator to submit the proof on Stellar.':'Settlement can begin when bidding closes.'):'Waiting for the coordinator to verify the submission.')
   return
  }
 }
 if(!prover||prover.length!==88)throw Error('Missing prover key.')
 await crypto.subtle.importKey('raw',Uint8Array.from(atob(prover),c=>c.charCodeAt(0)),{name:'ECDH',namedCurve:'P-256'},false,[])
 const fields=child(panel,'div',null,'privateFields')
 const input=(label,type)=>{
  const el=child(child(fields,'label',label),'input',null)
  el.type=type
  if(type==='file')el.accept='.json'
  return el
 }
 const lots=bid?null:input('Lots (1 to 100)','number')
 const cached=bid?savedBid(context,bid):null
 if(cached)child(fields,'p','Using the encrypted bid saved in this tab.')
 const backup=bid?backupSource(fields,child,input('Restore bid from device','file'),cached):null
 child(fields,'p','Use only your Bidloom bid password. Never enter a wallet recovery phrase or private key.','backupHint')
 const password=input('Backup password','password')
 if(lots){
  lots.min='1'
  lots.max='100'
  child(fields,'p','Use at least 12 characters. Keep your password and backup private.')
 }else child(fields,'p',inbox?'Send your encrypted bid to the local coordinator. The prover sees your bid. Your backup and password stay on this device.':'Send only the submission file to the prover before the settlement deadline. Keep your backup private.')
 password.autocomplete='off'
 password.maxLength=1024
 const action=child(fields,'button',bid?(inbox?'Send encrypted bid':'Export encrypted bid for prover'):'Prepare private bid')
 const suffix=sale.slice(-8)+'-'+slot+'.json'
 const exportFile=entry=>download('submission-'+suffix,JSON.stringify(entry))
 action.onclick=()=>run(async()=>{
  const secret=password.value
  password.value=''
  const api=await loadCalculator()
  if(bid){
   const text=await readBackup(backup())
   const sealed=await sealSubmission(api,context,bid,prover,text,secret)
   rememberBid({...context,bid},text)
   if(inbox){
    const res=await fetch(delivery,{...options,method:'POST',headers:{...options.headers,'Content-Type':'application/json'},body:JSON.stringify(sealed)}).catch(()=>null)
    if(res?.status===201||res?.status===409)return refresh()
   }
   exportFile(sealed)
   return note('Share only the submission file with the coordinator.')
  }
  const current=await registrationContext(server,deployment,owner)
  const n=Number(lots.value)
  if(!Number.isInteger(n)||n<1||n>100)throw Error('Enter a whole number from 1 to 100.')
  if(secret.length<12)throw Error('Use at least 12 characters for your backup password.')
  const prepared=await prepareRegistration(api,current,n,secret)
  await sealSubmission(api,current,prepared.publicRecord.bid,prover,prepared.backup,secret)
  fields.replaceChildren()
  child(fields,'strong',n+' lots · 100 test XLM refundable bond')
  const save=child(fields,'button','Save encrypted backup')
  const filename='private-backup-'+suffix
  const hint=child(fields,'p','Save the encrypted file for withdrawal. Bidloom checks it on this device.','backupHint')
  hint.setAttribute('role','status')
  const file=input('Confirm saved Bidloom file (.json)','file')
  const native=typeof window.showSaveFilePicker==='function'
  file.parentElement.hidden=native
  let checked=null
  function manual(){
   checked=null
   file.parentElement.hidden=false
   file.value=''
   download(filename,prepared.backup)
   hint.textContent='Choose the file you just downloaded to check it locally.'
  }
  save.onclick=async()=>{
   if(!native)return manual()
   try{
    save.disabled=true
    const saved=await saveAndCheck(window.showSaveFilePicker.bind(window),filename,prepared.backup)
    checked=saved
    file.value=''
    file.parentElement.hidden=true
    hint.textContent='Saved and checked on this device. Keep the file for withdrawal.'
    save.textContent='Save another copy'
   }catch(error){
    hint.textContent=error.name==='AbortError'?'Save cancelled. Try again when ready.':'Could not check the saved file. Use the download option below.'
   }finally{save.disabled=false}
  }
  if(native)child(fields,'button','Download and check manually','backupSwitch').onclick=manual
  child(fields,'p','Never enter a wallet recovery phrase or private key.','backupHint')
  const confirm=input('Confirm bid backup password','password')
  confirm.autocomplete='off'
  if(!deployment.mailbox)child(fields,'p','Keep the backup private. After registration, export the encrypted submission and deliver it to the prover before settlement.')
  if(deployment.mailbox)child(fields,'p','After confirmation the encrypted bid goes to the local coordinator. Keep the backup for withdrawal.')
  child(fields,'button',deployment.mailbox?'Sign and deliver encrypted bid':'Sign bid in Varial').onclick=()=>run(async()=>{
   const again=confirm.value
   confirm.value=''
   if(!checked&&!file.files[0])throw Error('Save and check your encrypted backup first.')
   const text=checked??await readBackup(file.files[0])
   const encrypted=await sealSubmission(api,current,prepared.publicRecord.bid,prover,text,again)
   const op=await registrationOperation(server,deployment,owner,prepared,text)
   rememberBid(prepared.publicRecord,text)
   await send(op,deployment.mailbox?async()=>{
    await fetch(delivery,{...options,method:'POST',headers:{...options.headers,'Content-Type':'application/json'},body:JSON.stringify(encrypted)}).catch(()=>null)
   }:undefined)

  })
 })
}
