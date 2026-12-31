import {backupSource,savedBid,forgetBid} from './bid-device.mjs'
import {invitation} from './invitation.mjs'
import claims from '../privacy/fixtures/testnet-claims.json' with {type:'json'}
import {allocationSnapshot} from './claims.mjs'
import {amount} from './portfolio.mjs'
import {parseWithdrawal} from './withdraw.mjs'

const short=id=>id.slice(0,6)+'...'+id.slice(-5)
export function privateLink(root,child,owner){
 if(invitation)child(root,'a','Private bidding · View invitation','privateLink').href='#invite'
 const link=child(root,'a',null,'privateLink')
 link.href='#private'
 const name=child(link,'span',null)
 child(name,'strong','Veil Claims · VCLM')
 child(name,'small',claims.bidders.includes(owner)?'Your private bid · Recover allocation':'Private round · Bidding closed')
 child(link,'b','View round →')
}

export async function privatePage(root,child,server,owner,note){
 const head=child(root,'section',null,'volumePanel proofIntro')
 child(head,'small','STELLAR TESTNET / VCLM')
 child(head,'h3','Veil Claims')
 child(head,'p','This two-bidder round has settled. The prover knew both bids. Wallets and withdrawals are public, so full withdrawals can reveal allocations.')
 const nav=child(head,'div',null,'privateNav')
 if(invitation&&!invitation.disabled)child(nav,'a','Private bidding').href='#invite'
 child(nav,'a','Verify proofs →').href='#proof'
 const sale=child(nav,'a','Contract '+short(claims.sale)+' ↗')
 sale.href='https://stellar.expert/explorer/testnet/contract/'+claims.sale
 sale.rel='noopener noreferrer'
 sale.target='_blank'
 note('Checking the reserve and allocation records…')
 const state=await allocationSnapshot(server)
 if(!head.isConnected)return
 const metrics=child(root,'div',null,'metrics')
 for(const [label,value] of [['Allocated',amount(state.round.raised*1000000n)],['Withdrawn',amount(state.total)],['In reserve',amount(state.remaining)],['Bonds returned','200']]){
  const tile=child(metrics,'section',null)
  child(tile,'span',label)
  child(tile,'b',value)
  child(tile,'small',label==='Bonds returned'?'Test XLM':'VCLM')
 }
 note(state.current?'Live Testnet balances match the receipts.':'Live balances are newer than the proof archive.')
 const panel=child(root,'section',null,'volumePanel privatePanel')
 child(panel,'h3','Recover allocation')
 const index=claims.bidders.indexOf(owner)
 if(owner&&index<0)child(panel,'p','Your connected account did not bid in this round.')
 child(panel,'p','Only the two original bidders can recover a balance. Use your encrypted Bidloom bid backup and its password.')
 const open=child(panel,'button','Open recovery')
 open.onclick=async()=>{
  if(open.dataset.loading)return
  open.dataset.loading='1'
  open.textContent='Loading local verifier…'
  try{
   const {loadCalculator,recoverAllocation}=await import('./recovery.mjs')
   const api=await loadCalculator()
   if(!open.isConnected)return
   open.remove()
   recoveryForm(panel,child,state,index,api,recoverAllocation)
  }catch{
   open.textContent='Retry loading verifier'
   delete open.dataset.loading
  }
 }
}

export function recoveryForm(panel,child,state,index,api,recover,deployment=claims,actions){
 const form=child(panel,'div',null,'privateFields')
 const field=(title,type)=>{
  const label=child(form,'label',title)
  const input=child(label,type==='select'?'select':'input',null)
  if(type!=='select')input.type=type
  if(type==='file')input.accept='.json,application/json'
  return input
 }
 const slot=field('Original bidder','select')
 deployment.bidders.forEach((id,i)=>{child(slot,'option','Bidder '+(i+1)+' · '+short(id)).value=String(i)})
 slot.value=String(Math.max(0,index))
 if(actions)slot.parentElement.hidden=true
 const cached=actions?savedBid({sale:deployment.sale,account:deployment.bidders[index],slot:index},state.round.bids[index]):null
 if(cached)child(form,'p','Using the encrypted bid saved in this tab.')
 if(actions?.reply)child(form,'p','Encrypted allocation received.')
 child(form,'p','Bid files are checked locally. Never enter a wallet recovery phrase or private key.','backupHint')
 const file=field('Restore bid from device','file')
 const source=backupSource(form,child,file,cached)
 const envelope=field('Separate allocation message (optional)','file')
 const password=field('Backup password','password')
 password.autocomplete='off'
 password.maxLength=1024
 const controls=child(form,'div',null,'privateNav')
 const submit=child(controls,'button','Check allocation')
 const clear=child(controls,'button','Clear')
 const status=child(form,'span','Files stay on this device.')
 status.setAttribute('role','status')
 const result=child(form,'div',null,'privateResult')
 let generation=0,timer,expiresAt=0
 function reset(){
  generation++
  clearTimeout(timer)
  expiresAt=0
  password.value=file.value=envelope.value=''
  result.replaceChildren()
  result.style.display=''
  submit.hidden=false
  status.textContent='Files stay on this device.'
 }
 clear.onclick=reset
 if(cached)child(controls,'button','Forget saved bid').onclick=()=>{
  forgetBid()
  dispose()
  form.remove()
  recoveryForm(panel,child,state,index,api,recover,deployment,actions)
 }
 slot.onchange=reset
 form.addEventListener('input',e=>{if(!result.contains(e.target)&&result.childElementCount)reset()})
 const cleanup=new AbortController()
 const dispose=()=>{reset();cleanup.abort()}
 function expire(){
  reset()
  status.textContent='Allocation cleared after 60 seconds. Check again to continue.'
 }
 function syncVisibility(){
  if(document.hidden)password.value=''
  if(!expiresAt)return
  // Background tabs can defer timers. Check the deadline before showing anything.
  if(Date.now()>=expiresAt)return expire()
  result.style.display=document.hidden?'none':''
 }
 document.addEventListener('visibilitychange',syncVisibility,{signal:cleanup.signal})
 window.addEventListener('pagehide',dispose,{signal:cleanup.signal})
 const observer=new MutationObserver(()=>{if(!form.isConnected){dispose();observer.disconnect()}})
 observer.observe(document.getElementById('ops'),{childList:true})
 submit.onclick=async()=>{
  const i=Number(slot.value),backup=source(),message=envelope.files[0]
  if(!backup||backup.size>16384||message?.size>4096||!password.value){
   status.textContent='Choose a single encrypted backup (up to 16 KB) and enter its password.'
   return
  }
  const secret=password.value
  reset()
  const attempt=generation
  submit.hidden=true
  status.textContent='Checking both commitments locally…'
  try{
   if(actions&&i!==index)throw Error('Wallet mismatch')
   const ctx={sale:deployment.sale,slot:i,account:deployment.bidders[i]}
   const original=await backup.text()
   let recovered
   try{recovered=await recover(api,ctx,state,original,secret,await message?.text())}
   catch(e){
    if(message||!actions?.reply)throw e
    recovered=await recover(api,ctx,state,original,secret,actions.reply)
   }
   const {balance,updated}=recovered
   if(attempt!==generation||!form.isConnected)return
   status.textContent='Verified against the loaded ledger. Hidden while away. Clears after 60 seconds.'
   for(const [label,n] of [['Allocated',balance.tokens],['Withdrawn',balance.withdrawn],['Available',balance.available]]){
    const row=child(result,'div',null)
    child(row,'span',label)
    child(row,'strong',amount(n)+' VCLM')
   }
   if(updated)child(result,'button','Save encrypted allocation').onclick=()=>{
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([updated],{type:'application/json'}))
    link.download='veil-vclm-allocation.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),3000)
   }
   if(actions&&balance.available>0n){
    const input=child(child(result,'label','Amount to withdraw (VCLM)'),'input',null)
    input.inputMode='decimal'
    input.placeholder='0.00'
    child(result,'p','The amount and wallet are public. Withdrawing everything can reveal your allocation.')
    const sign=child(result,'button','Review withdrawal')
    sign.onclick=()=>actions.run(async()=>{
     const units=parseWithdrawal(input.value.trim(),balance.available)
     const active=()=>attempt===generation&&form.isConnected
     if(!active())return
     status.textContent='Preparing your proof locally…'
     try{await actions.request({ctx,units,backup:updated||original,password:secret,active,tokens:balance.tokens,expiresAt})}
     finally{reset()}
    })
   }
   expiresAt=Date.now()+60000
   timer=setTimeout(expire,60000)
   syncVisibility()
  }catch{
   if(attempt!==generation)return
   status.textContent='Could not verify. Check the bidder, password and allocation files.'
   submit.hidden=false
  }
 }
}
