import {walletBatch} from './wallet-batch.mjs'
import {invitePage} from './invite.mjs'
import {showWithdrawal} from './withdraw-receipt.mjs'
import {artwork} from './launch-board.mjs'
import archive from './pooled-demo.json' with {type:'json'}

const clock=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0')
const receiptName=name=>name==='accounts'?'Fund accounts':name.endsWith('Deploy')||name==='deploy'?'Deploy contract':name.endsWith('Execute')?'Pooled swap':name.replace(/^(buy|wallet)/,'').replace('Register','Deposit ').replace('Redeem','Payout ').replace(/(\d)$/,(_,n)=>Number(n)+1).replace(/^./,c=>c.toUpperCase())
function diagram(bid){
 const peers=bid?[112,228]:[48,129,211,292]
 return '<svg viewBox="0 0 340 170" aria-hidden="true"><defs><linearGradient id="wire" x2="0" y2="1"><stop stop-color="#719db9"/><stop offset="1" stop-color="#72f5bc"/></linearGradient></defs>'+
 peers.map((x,i)=>'<path d="M'+x+' 45 C'+x+' 90 170 61 170 103" stroke="url(#wire)" fill="none" stroke-width="1.8"/><circle cx="'+x+'" cy="31" r="21" fill="#112e3d" stroke="#396076"/><g transform="translate('+(x-10)+' 21)" fill="'+['#7cebcf','#b89fff','#80bdff','#ffc487'][i]+'"><circle cx="10" cy="6" r="5"/><path d="M1 19a9 8 0 0 1 18 0Z"/></g>').join('')+
 '<circle cx="170" cy="122" r="43" fill="#65ffc3" opacity=".045"/><circle cx="170" cy="122" r="34" fill="#133f3c" stroke="#388370"/><circle cx="170" cy="122" r="25" fill="#7aefbf"/><path d="M163 120v-5a7 7 0 0 1 14 0v5" fill="none" stroke="#0d3234" stroke-width="3"/><rect x="159" y="119" width="22" height="15" rx="4" fill="#0d3234"/><path d="M170 125v4" stroke="#7aefbf" stroke-width="3" stroke-linecap="round"/></svg>'
}
export function roundPage({kind,root,child,owner,server,run,connect,refresh,wallet,note,network,getAddress,signTransaction}){
 const guest=kind==='demo',bid=kind==='bid',recorded=location.origin!=='http://localhost:4193'
 const nav=child(root,'nav',null,'privacyNav')
 nav.setAttribute('aria-label','Privacy tools')
 for(const [label,path] of [['Overview','proof'],...(recorded?[]:[['Private trade','round/pool'],['Private bid','round/bid']]),[recorded?'Receipts':'Live demo','round/demo']]){
  const a=child(nav,'a',label)
  a.href='#'+path
  if(path==='round/'+kind)a.setAttribute('aria-current','page')
 }
 const layout=child(root,'div',null,'roundLayout')
 const info=child(layout,'aside',null,'roundInfo')
 const card=child(layout,'section',null,'roundConsole')
 const pair=child(card,'div',null,'roundPair')
 child(pair,'span',null,'pairImage').style.backgroundImage=artwork(bid?'gem':'orbit')
 const name=child(pair,'div')
 child(name,'b',bid?'VCLM':'VORB / XLM')
 child(name,'small',bid?'Private auction':guest?'Pooled buy demo':'Pooled buy')
 child(pair,'span',recorded?'Recorded':'Testnet','roundTag')
 const meter=child(card,'div',null,'roundMeter')
 const steps=(bid?['Prepare','Bid','Settle','Withdraw']:['Prepare','Deposit','Swap','Claim']).map(x=>child(meter,'span',x))
 function step(n){steps.forEach((s,i)=>s.className=i<n?'done':i===n?'current':'')}
 step(0)
 const metric=child(card,'div',null,'roundMetric')
 child(metric,'small',guest?'Total pooled buy':bid?'Refundable bond':'Order deposit')
 child(metric,'b',guest?'0.5':bid?'100':'0.2')
 child(metric,'span','XLM')
 if(!guest)child(metric,'small',bid?'Plus network fees. Keep your bid backup.':'Buy 0.01–0.2 XLM of VORB. Unspent XLM is returned at claim.')
 const status=child(card,'div','','roundStatus')
 status.setAttribute('role','status')
 const button=child(card,'button','','roundStart')
 button.hidden=true
 const body=child(card,'div',null,'roundBody')
 const links=child(card,'details',null,'roundLinks')
 const summary=child(links,'summary','Transaction receipts')
 const list=child(links,'div')
 links.hidden=true
 const title=child(info,'div',null,'flowTitle')
 child(title,'b',bid?'2 sealed bids':'4 orders')
 child(title,'span','→')
 child(title,'b',bid?'1 allocation proof':'1 swap')
 child(info,'div',null,'flowGraphic').innerHTML=diagram(bid)
 child(info,'p',guest?'Four disposable accounts funded by Friendbot. No wallet needed.':bid?'You bid alongside one automated bidder.':'You join three automated buyers.')
 const visibility=child(info,'div',null,'roundVisibility')
 for(const [label,value] of [['Coordinator sees',bid?'Bid sizes':'Order sizes'],['Public','Wallets, totals, payouts & refunds']]){
  const r=child(visibility,'div')
  child(r,'span',label)
  child(r,'b',value)
 }
 child(info,'small','Refunds can reveal amounts.'+(recorded?'':' Keep the local server running.'))
 const proof=child(info,'a','Verify recorded proofs ↗')
 proof.href='#proof'
 function receiptsView(receipts){
  links.hidden=!receipts.length
  if(list.childElementCount===receipts.length)return
  summary.textContent=receipts.length+' confirmed transactions'
  list.replaceChildren()
  for(const {name,hash,ledger} of receipts){
   const a=child(list,'a')
   child(a,'span',receiptName(name))
   child(a,'small','Ledger '+ledger+' ↗')
   a.href='https://stellar.expert/explorer/testnet/tx/'+hash
   a.rel='noopener noreferrer';a.target='_blank'
  }
 }
 if(recorded){
  step(4)
  status.textContent='4 payouts confirmed · Completed Testnet round'
  receiptsView(archive)
  links.open=true
  child(info,'p','Fresh rounds require the local coordinator.')
  return
 }
 if(!guest&&!owner){
  status.hidden=true
  button.hidden=false
  button.textContent='Connect wallet'
  button.onclick=()=>run(async()=>{if(await connect())await refresh()})
  return
 }
 const session='/_round/'+kind+'/'+(guest?'guest':owner)
 let last='',timer,revision=0
 async function poll(start=false){
  clearTimeout(timer)
  const current=++revision
  button.hidden=true
  if(start)status.textContent='Preparing accounts…'
  try{
   const response=await fetch(session+(start==='repeat'?'/repeat':start?'/start':'/status'),{method:start?'POST':'GET',headers:{'X-Veil':'1','Content-Type':'application/json'},cache:'no-store',redirect:'error'})
   if(!response.ok)throw Error()
   const data=await response.json()
   if(current!==revision||!card.isConnected)return
   const {phase,invite,receipts=[],close}=data
   const active=!['complete','idle','error','expired'].includes(phase)
   const left=close-Math.floor(Date.now()/1000)
   const deposits=receipts.filter(t=>t.name.includes('Register')).length
   const paid=receipts.filter(t=>t.name.includes('Redeem')).length
   step(phase==='complete'?(guest?4:3):paid?3:phase==='waiting'||phase==='settling'||deposits===4||phase==='proving'&&bid?2:invite||deposits?1:0)
   const remaining=active&&left>0?' · '+clock(left)+' left':''
   status.textContent=phase==='idle'?'':data.message+remaining
   status.hidden=phase==='idle'
   if(phase==='ready')status.textContent=left>0?'Registration closes in '+clock(left):bid?'Bidding closed. Check your bid below.':'Checking deposits…'
   if(guest&&phase==='proving')status.textContent=paid?paid+' of 4 payouts confirmed':deposits===4&&left<=0?'Settling the swap…':deposits+' of 4 deposits confirmed'+remaining
   if(phase==='complete')status.textContent=guest?'All 4 payouts verified':bid?'Allocation ready':'Swap settled'
   button.hidden=active||phase==='complete'
   button.textContent=phase==='error'?'Retry round':guest?'Run live demo':bid?'Prepare private auction':'Prepare pooled buy'
   button.onclick=()=>poll(true)
   receiptsView(receipts)
   if(phase==='complete'&&guest){
    button.hidden=false
    button.textContent='Run another live demo'
    button.onclick=()=>{links.open=false;poll('repeat')}
   }
   if(active)timer=setTimeout(()=>poll(),4000)
   if(!invite||guest)return
   const key=(invite.sale||invite.executor)+(phase==='complete'?'done':phase==='expired'?'expired':'open')
   if(key===last)return
   last=key
   body.replaceChildren()
   if(bid){
    await invitePage({root:body,child,server,wallet,owner,note,run,refresh,deployment:{...invite,mailbox:session+'/delivery/'},
     onWithdrawal:data=>{
      showWithdrawal(metric,child,data)
      status.hidden=true
      if(data.fresh){
       metric.tabIndex=-1
       metric.focus({preventScroll:true})
       metric.scrollIntoView({block:'nearest'})
      }
      if(data.receipt){
       const {hash,ledger}=data.receipt
       receiptsView([...receipts,{name:'Withdrawal',hash,ledger}])
      }
     }})
   }else{
    const form=child(body,'section',null,'tradePanel')
    walletBatch({form,child,server,who:owner,connect,network,getAddress,signTransaction,run,session})
   }
  }catch{
   if(!card.isConnected)return
   last=''
   status.hidden=false
   status.textContent='Round unavailable. Check Testnet and the local server.'
   button.hidden=false
   button.textContent='Check again'
   button.onclick=()=>poll()
  }
 }
 void poll()
}
