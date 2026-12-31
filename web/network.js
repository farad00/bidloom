import {recordedRounds,archivedOrbit,marketArt,artwork,cover,roundCard,ribbon} from './launch-board.mjs'
import {swapHome,snapshot} from './swap-home.mjs'
import {walletBatch} from './wallet-batch.mjs'
import {batchLookup} from './batch-lookup.mjs'
import {invitation} from './invitation.mjs'
import {proofPage} from './proof.mjs'
import {showAnalytics,showPairs} from './analytics.mjs'
import {saveBid,openBid} from './backup.mjs'
import {selectMarkets,savedMarkets} from './discovery.mjs'
import {evidencePanel} from './evidence.mjs'
import {initialHistory,recentSwaps} from './sync.mjs'
import {mountHistory} from './chart.mjs'
import orbit from './orbit.json' with {type:'json'}
import {privateLink,privatePage} from './private-round.mjs'
import {position,amount,remaining} from './portfolio.mjs'
import './polyfill.js'
import './factory.js'
import {ledgerRead} from './ledger.mjs'
import {Address,Asset,Contract,Networks,TransactionBuilder,rpc,nativeToScVal,scValToNative,xdr} from '@stellar/stellar-sdk'
import {walletPicker} from './wallet.mjs'
import {isAllowed,setAllowed,isConnected,requestAccess,getNetworkDetails,signTransaction,getAddress} from '@stellar/freighter-api'
import {allocation,commitment,format,parseAmount,quote,tradeQuote,tradeDetails,unit} from './math.mjs'

const net=Networks.TESTNET,server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:15000})
const $=id=>document.getElementById(id)
const addr=a=>new Address(a).toScVal()
const val=(v,type)=>nativeToScVal(v,{type})
const bytes=b=>xdr.ScVal.scvBytes(Buffer.from(b))
$('skip').onclick=e=>{e.preventDefault();$('chain').focus()}
const box=$('chain'),msg=$('status'),actions=$('ops')
const chooseWallet=walletPicker(document,{isConnected,isAllowed,setAllowed,getAddress,requestAccess,network})
let who,contract,sale,bid,busy=false,pending
const key=()=>['veil.testnet',contract.contractId(),who].join('.')
const markets=new Map()
let draft=null
let clocks=[]
if(globalThis.location)setInterval(()=>{
 for(const {timer,deadline} of clocks)timer.textContent=remaining(deadline)
},1000)
let currentPage=()=>browse()
function screen(title,refreshPage){
 boardGeneration++
 clocks=[]
 document.title=title+' | Bidloom'
 $('tools').hidden=title!=='Launches'
 $('swap').setAttribute('aria-pressed',String(title==='Swap'))
 $('pairs').setAttribute('aria-pressed',String(title==='Pairs'))
 $('analytics').setAttribute('aria-pressed',String(title==='Analytics'))
 $('proof').setAttribute('aria-pressed',String(title==='Privacy proof'))
 $('mainNav').setAttribute('data-page',title)
 $('myBids').setAttribute('aria-pressed',String(title==='My bids'))
 $('portfolio').setAttribute('aria-pressed',String(title==='Portfolio'))
 $('discover').setAttribute('aria-pressed',String(title==='Launches'))
 $('sectionTitle').textContent=title
 $('sectionTitle').setAttribute('aria-level',title==='Launches'?'2':'1')
 actions.className=''
 actions.replaceChildren()
 currentPage=refreshPage
}
function note(s){msg.textContent=s}
function line(s){const p=document.createElement('p');p.textContent=s;actions.append(p)}
function field(label,init){
 const caption=document.createElement('label');caption.textContent=label;caption.htmlFor='field'+actions.children.length;actions.append(caption)
 const el=document.createElement('input');el.id=caption.htmlFor;el.placeholder=label;el.setAttribute('aria-label',label);el.value=init;actions.append(el);return el
}
function button(s,fn){
 const el=document.createElement('button');el.textContent=s;el.onclick=()=>run(fn);actions.append(el)
}
async function run(fn){
 if(busy)return
 busy=true;$('mainNav').inert=true;$('faucet').disabled=true;$('newSale').disabled=true;$('wallet').disabled=fn!==routeBrowse;box.querySelectorAll('button,input,select').forEach(el=>el.disabled=true)
 try{await fn()}catch(err){note(err.message==='Failed to fetch'?'Could not reach Stellar Testnet. Check your connection and try again.':err.message||String(err))}
 finally{busy=false;$('mainNav').inert=false;$('faucet').disabled=false;$('newSale').disabled=$('wallet').disabled=false;box.querySelectorAll('button,input,select').forEach(el=>el.disabled=false)}
}
async function network(){
 const w=await getNetworkDetails()
 if(w.error||!w.networkPassphrase)throw Error('Could not read the network from Varial. Open the extension and retry.')
 if(w.networkPassphrase!==net)throw Error('Choose Stellar Testnet in your wallet.')
}
async function tx(method,args){
 return new TransactionBuilder(await server.getAccount(who),{fee:'1000',networkPassphrase:net})
 .addOperation(contract.call(method,...args)).setTimeout(120).build()
}
const readContract=(target,method,...args)=>ledgerRead(server,target,method,...args)
const view=(method,...args)=>readContract(contract,method,...args)
function receipt(label,hash){
 note(label+' · '+hash)
 const link=document.createElement('a')
 link.textContent='View transaction on Stellar Expert'
 link.target='_blank';link.rel='noopener noreferrer'
 link.href='https://stellar.expert/explorer/testnet/tx/'+hash
 actions.append(link)
}
async function check(feedback){
 const hash=pending
 if(!hash)return
 currentPage=()=>check(feedback)
 for(let i=0;i<25;i++){
 const res=await server.getTransaction(hash)
 if(res.status==='SUCCESS'||res.status==='FAILED'){
 pending=null;localStorage.removeItem(key()+'.pending')
 if(contract.contractId()===globalThis.VEIL_FACTORY){
   if(res.status==='FAILED'){
    currentPage=createPage
    note('Launch failed. Check the transaction and try again.')
    if(actions.className!=='creator')createPage()
    const failed=child(actions,'a','View failed transaction ↗')
    failed.href='https://stellar.expert/explorer/testnet/tx/'+hash
    failed.target='_blank';failed.rel='noopener noreferrer'
    return
   }
   launchSuccess(String(scValToNative(res.returnValue)),hash)
   return
 }
 if(feedback&&feedback.active()){
  currentPage=feedback.reload
  await feedback.finish(res,hash)
  return
 }
 await refresh();receipt(res.status,hash)
 const owner=who
 nativeBalance(owner).then(n=>showBalance(owner,n)).catch(()=>{})
 return
 }
 await new Promise(resolve=>setTimeout(resolve,1800))
 }
 note('Still pending. Refresh to check '+hash)
}
function send(method,...args){return submitTransaction(method,args)}
async function submitTransaction(method,args,feedback){
 if(pending)return check()
 await network()
 if((await getAddress()).address!==who)throw Error('Wallet changed. Reconnect.')
 note('Checking '+method+' on testnet…')
 const prepared=await server.prepareTransaction(await tx(method,args))
 if(feedback)feedback.progress('Confirm in your wallet…')
 else note('Review and sign in Varial.')
 const signed=await signTransaction(prepared.toXDR(),{networkPassphrase:net,address:who})
 if(signed.error||!signed.signedTxXdr)throw Error('Wallet declined signing.')
 const signedTx=TransactionBuilder.fromXDR(signed.signedTxXdr,net)
 if(!signedTx.hash().equals(prepared.hash()))throw Error('Transaction changed. Submission stopped.')
 const hash=signedTx.hash().toString('hex')
 pending=hash;localStorage.setItem(key()+'.pending',hash)
 currentPage=()=>check(feedback)
 if(feedback)feedback.progress('Confirming on Stellar…',hash)
 else note('Checking '+hash)
 const r=await server.sendTransaction(signedTx)
 if(!['PENDING','DUPLICATE'].includes(r.status)){
 pending=null;localStorage.removeItem(key()+'.pending')
 currentPage=feedback?.reload??(()=>browse())
 throw Error('RPC returned '+r.status)
 }
 await check(feedback)
}
function passwordField(label,creating=false){
 const input=field(label,'')
 input.type='password'
 input.autocomplete=creating?'new-password':'current-password'
 return input
}
async function digest(n,salt){
 return commitment(addr(contract.contractId()).toXDR(),addr(who).toXDR(),n,salt)
}
function backupForm(id,local,reveal){
 let useSaved=!!local
 const toggle=local?child(actions,'button','Restore bid from device','backupSwitch'):null
 const label=actions.children.length
 const restore=field('Restore bid from device','');restore.type='file';restore.accept='.json,application/json'
 const caption=actions.children[label]
 const unlock=passwordField('Bid backup password (encrypted files only)')
 unlock.autocomplete='off'
 const hint=child(actions,'p',null,'backupHint')
 hint.setAttribute('role','status')
 function display(){
  restore.hidden=caption.hidden=useSaved
  if(toggle)toggle.textContent=useSaved?'Restore bid from device':'Use saved browser copy'
  hint.textContent=(useSaved?'Using the bid saved in this browser. ':'Choose your Bidloom bid JSON file. ')+'Checked on this device. Never enter a wallet recovery phrase or private key.'
  unlock.value=''
  restore.value=''
 }
 display()
 if(toggle)toggle.onclick=()=>{useSaved=!useSaved;display();if(!useSaved)restore.focus()}

 button(reveal?'Reveal my bid':'Check backup',async()=>{
 const file=useSaved?null:restore.files[0]
 if(file?.size>4096)throw Error('Invalid reveal backup.')
 const backup=useSaved?local:await file?.text()
 if(!backup)throw Error('Choose your Bidloom bid backup.')
 const secret=unlock.value
 unlock.value=''
 const v=await openBid(backup,secret,id,who),salt=Buffer.from(v.salt,'hex')
 if(v.id!==id||v.who!==who||!Buffer.from(await digest(v.n,salt)).equals(Buffer.from(bid.hash)))throw Error('Backup does not match this bid.')
 if(!reveal){note('Backup matches your sealed bid. No transaction was sent.');return}
 await send('reveal',addr(who),val(v.n,'u32'),bytes(salt))
 })
}
async function refresh(){
 const selected=contract.contractId()
 screen('Your position',async()=>{if(await connect())await openSale(selected)})
 note('Reading testnet…')
 const id=contract.contractId()
 sale=await view('info')
 if(String(sale.xlm)!==Asset.native().contractId(net))throw Error('Payment asset is not native testnet XLM.')
 bid=await view('bid',addr(who))
 if(sale.state===1){
  const [holding,balance]=await Promise.all([readContract(new Contract(sale.asset),'holding',addr(who)),nativeBalance(who)])
  showBalance(who,balance)
  return market(id,sale,holding,balance)
 }
 const now=Math.floor(Date.now()/1000)
 note(phaseOf(sale)[0]+' · '+who.slice(0,6)+'…'+who.slice(-5))
 line('Sale '+id+' · Asset '+sale.asset)
 line(sale.bids+' bids · '+sale.lots+' revealed lots')
 if(sale.state===0)countdown(actions,now<sale.close?sale.close:now<sale.end?sale.end:sale.lots&&now<sale.expiry?sale.expiry:null)
 const local=localStorage.getItem(key())
 let previous
 try{previous=local&&JSON.parse(local)}catch{}
 const locked=!!previous?.format
 if(local&&sale.state===0&&now<sale.end&&!bid?.lots){
 line(locked?'Encrypted backup. Keep the password until you reveal.':'Unencrypted backup. Keep the file private.')
 button('Save a copy of my bid',()=>{
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([local],{type:'application/json'}))
 link.download='veil-'+id.slice(-8)+'-'+who.slice(-6)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)
 })
 }
 if(sale.state===0&&now<sale.close){
 line('Bidding ends '+new Date(Number(sale.close)*1000).toLocaleString())
 if(bid){
  line('Your bid is sealed.')
  line('Reveal between '+new Date(Number(sale.close)*1000).toLocaleString()+' and '+new Date(Number(sale.end)*1000).toLocaleString()+'.')
  backupForm(id,local,false)
 }
 else{
 line('Lock 100 test XLM. Each lot costs 1 test XLM. Save your reveal backup.')
 line('Your address and deposit are public. Your lot count stays hidden until you reveal it. Claims and trades are public.')
 const lots=field('Lots (1-100)',previous?.n??(locked?'':25))
 lots.type='number';lots.min='1';lots.max='100'
 const password=(!local||locked)?passwordField(locked?'Existing backup password':'Backup password (optional, 12+ characters)',!local):null
 const repeat=!local?passwordField('Confirm backup password',true):null
 line(locked?'Enter your original password to reuse your saved bid.':local?'Your saved bid will be reused.':'Use a unique bid password to encrypt both copies. Leave blank for plaintext. Never enter a wallet recovery phrase or private key.')
 button('Seal bid',async()=>{
 const pass=password?.value||''
 if(repeat&&pass!==repeat.value)throw Error('Backup passwords do not match.')
 const prior=local?await openBid(local,pass,id,who):null
 const n=locked&&!lots.value?prior.n:Number(lots.value)
 const salt=prior?Buffer.from(prior.salt,'hex'):crypto.getRandomValues(new Uint8Array(32))
 if(prior&&prior.n!==n)throw Error('A previous attempt exists. Reuse its original lot count.')
 const hash=await digest(n,salt)
 if(!prior)localStorage.setItem(key(),await saveBid({n,salt:Buffer.from(salt).toString('hex'),who,id},pass))
 if(password)password.value=''
 if(repeat)repeat.value=''
 try{await send('seal',addr(who),bytes(hash))}
 catch(error){
  if(!pending)await refresh()
  throw error
 }
 })
 }
 }else if(sale.state===0&&now<sale.end){
 line('Reveal by '+new Date(Number(sale.end)*1000).toLocaleString())
 if(bid&&!bid.lots){
 backupForm(id,local,true)
 }else line(bid?'Bid revealed.':'No bid from this account.')
 }else if(sale.state===0){
 if(sale.lots===0n||now>=sale.expiry)button('Cancel expired sale',()=>send('cancel'))
 else{
 line('Funding is permanent. The funder receives no LP shares.')
 button('Fund pool · 100 test XLM',()=>send('fund',addr(who)))
 }
 }else{
 line(sale.state===1?'Trading open':'Sale cancelled')
 if(sale.state===2&&sale.creator===who&&sale.y===0n)button('Recover unsold supply',()=>send('recover'))
 if(bid&&!bid.claimed){
 const cost=sale.state===1?allocation(bid.prefix,BigInt(bid.lots),sale.lots):0n
 line(format(cost*1000000n)+' tokens + '+format(100n*unit-cost)+' test XLM.')
 button('Claim',()=>send('claim',addr(who)))
 }

 }
}
function orbitReceipts(id){
 if(id!==orbit.sale||!orbit.receipts.length)return
 evidencePanel(actions,child)
 const details=child(actions,'details',null,'proof')
 child(details,'summary','Testnet launch receipts ('+orbit.receipts.length+')')
 const labels={launch:'Launch',seal:'Sealed bid',reveal:'Reveal',fund:'Pool funded',claim:'Claim',buy:'Buy',sell:'Sell'}
 for(const {hash,label,ledger,input,output} of orbit.receipts){
  const [type,index]=label.split(' ')
  const link=child(details,'a',labels[type]+(index===undefined?'':' #'+(Number(index)+1)))
  if(input)child(link,'small',input+' to '+output)
  child(link,'small','Ledger '+ledger+' \u2197')
  link.href='https://stellar.expert/explorer/testnet/tx/'+hash
  link.target='_blank';link.rel='noopener noreferrer'
 }
}

function recordedMarket(){
 const {item,data,ledger}=archivedOrbit()
 screen('Recorded market',browse)
 actions.className='market listings'
 note('Archived pool at ledger '+ledger.toLocaleString('en-US')+' · No live trading')
 const info=child(actions,'section',null,'marketInfo')
 const head=child(info,'div',null,'pair')
 child(head,'strong','Veil Orbit · VORB / XLM')
 child(head,'button','All launches').onclick=()=>run(routeBrowse)
 const form=child(actions,'section',null,'tradePanel archiveQuote')
 child(form,'h3','Trade VORB')
 child(form,'p','Recorded reserves · Estimates only')
 const tabs=child(form,'div',null,'tradeTabs')
 const buy=child(tabs,'button','Buy'),sell=child(tabs,'button','Sell')
 const label=child(form,'label','You pay · XLM')
 const value=child(label,'input',null)
 value.inputMode='decimal'
 const result=child(form,'output',null)
 result.setAttribute('aria-live','polite')
 let side=true
 function update(){
  try{result.textContent='Estimated output · '+amount(tradeQuote(data,side,value.value,50).output)+(side?' VORB':' XLM')}
  catch(e){result.textContent=e.message}
 }
 function toggle(b){
  side=b;value.value=b?'1':'1000000'
  label.firstChild.textContent=b?'You pay · XLM':'You pay · VORB'
  buy.setAttribute('aria-pressed',String(b));sell.setAttribute('aria-pressed',String(!b));update()
 }
 buy.onclick=()=>toggle(true);sell.onclick=()=>toggle(false);value.oninput=update;toggle(true)
 child(form,'button','Check live market','execute').onclick=()=>openListing(1)
 child(form,'button','Verify trades').onclick=()=>$('proof').click()
 mountHistory(actions,info,server,item.sale,item.asset,'VORB',null,null,data,()=>{})
}
function market(id,data,holding,balance){
 const meta=markets.get(id),symbol=meta?.item.ticker||'tokens'
 actions.className='market listings'
 $('sectionTitle').textContent=meta?.item.name||'Market'
 note('')
 const info=child(actions,'section',null,'marketInfo')
 const head=child(info,'div',null,'pair')
 child(head,'b',symbol.slice(0,2).toUpperCase(),'coin')
 const pair=child(head,'div',null)
 const stats=[]
 child(pair,'strong',symbol+' / XLM')
 child(pair,'small','Trading on Stellar Testnet')
 for(const [label,value] of [['Current price per 1M',amount(data.x*1000000n*unit/data.y)+' XLM'],['XLM in pool',amount(data.x)], [symbol+' in pool',amount(data.y)]]){
  const row=child(info,'div',null,'marketStat')
  child(row,'span',label);stats.push(child(row,'b',value))
 }
 const explorer=child(info,'a','Sale '+id.slice(0,6)+'...'+id.slice(-5)+' \u2197')
 explorer.href='https://stellar.expert/explorer/testnet/contract/'+id
 explorer.target='_blank';explorer.rel='noopener noreferrer'
 if(meta)child(info,'button','Copy link').onclick=()=>run(async()=>{
  await navigator.clipboard.writeText(location.origin+location.pathname+'#launch/'+meta.index)
  note('Launch link copied. Local links work on this computer only.')
 })
 child(info,'button','All launches').onclick=()=>run(()=>routeBrowse(meta?.offset||0))
 if(holding!==null&&bid&&!bid.claimed){
  const payout=position(data,bid,holding,who)
  child(info,'p',amount(payout.tokens)+' '+symbol+' and '+amount(payout.refund)+' XLM available')
  child(info,'button','Claim').onclick=()=>run(()=>send('claim',addr(who)))
 }
 const markStale=tradePanel(data,holding,balance,symbol,id,{
  history:(res,hash)=>appendSwap?.(res,hash),
  update(next){
   Object.assign(data,next)
   stats[0].textContent=amount(data.x*1000000n*unit/data.y)+' XLM'
   stats[1].textContent=amount(data.x)
   stats[2].textContent=amount(data.y)
  }
 })
 const form=actions.querySelector?.('.tradePanel')
 if(form)form.prepend(child(form,'h3','Trade '+symbol))
 const appendSwap=mountHistory(actions,info,server,id,data.asset,symbol,holding===null?null:who,recentSwaps,data,markStale)
 orbitReceipts(id)
}
function tradePanel(data,holding,balance,symbol,id,marketView){
 const form=child(actions,'section',null,'tradePanel')
 const tabs=child(form,'div',null,'tradeTabs')
 const buyButton=child(tabs,'button','Buy')
 const sellButton=child(tabs,'button','Sell')
 if(localRounds())roundLink(tabs,id===orbit.sale?'Private trade':'Private · VORB','pool')
 const caption=child(form,'label','You pay')
 const input=child(caption,'input',null)
 input.inputMode='decimal'
 const limits=child(form,'label','Slippage limit')
 const limit=child(limits,'select',null)
 for(const bps of [10,50,100]){
  const option=child(limit,'option',bps/100+'%')
  option.value=String(bps)
 }
 limit.value='50'
 const result=child(form,'output',null)
 result.setAttribute('aria-live','polite')
 const floor=child(form,'small','')
 const submit=child(form,'button',null,'execute')
 const available=child(caption,'small','')
 const quick=child(form,'div',null,'quick')
 const presets=new Map()
 let preferred
 const payUnit=child(caption,'b','','payUnit')
 const hint=child(form,'small','','tradeHint')
 const details=child(form,'div',null,'quoteDetails')
 form.insertBefore?.(details,submit)
 const priceRow=child(details,'div')
 child(priceRow,'span','Avg. price per 1M '+symbol)
 const priceLabel=child(priceRow,'b')
 const impactRow=child(details,'div')
 child(impactRow,'span','Price impact')
 const impactLabel=child(impactRow,'b')
 const feeRow=child(details,'div')
 child(feeRow,'span','Pool fee (included)')
 child(feeRow,'b','0.25%')
 const warning=child(details,'small')
 let empty=balance===0n
 if(empty)hint.textContent='Friendbot sends free test XLM to your public address. No signature required.'
 else hint.textContent='Public Testnet swap. Your wallet and amounts are visible. Network fee is separate.'
 const saved=draft?.id===id?draft:null
 let buy=true,stale=false
 function read(){
  if(!buy&&holding===0n)throw Error('Insufficient token balance. Buy first to sell.')
  const q=tradeQuote(data,buy,input.value,Number(limit.value))
  if(buy&&balance!==null&&q.n>=balance)throw Error('Leave XLM for reserves and fees.')
  if(!buy&&holding!==null&&q.n>holding)throw Error('Insufficient token balance.')
  return q
 }
 function update(){
  const currency=buy?' '+symbol:' XLM'
  let selected
  try{selected=parseAmount(input.value)}catch{/* No preset for invalid input. */}
  if(!selected||presets.get(preferred)!==selected)preferred=[...presets].find(([,n])=>n===selected)?.[0]
  for(const button of presets.keys()){
   button.setAttribute('aria-pressed',String(button===preferred))
  }
  draft={id,buy,value:input.value,limit:limit.value}
  details.hidden=true
  if(!input.value){result.textContent='Enter an amount';floor.textContent='';return}
  if(empty){result.textContent='Fund your wallet to trade';floor.textContent='';return}
  try{
   const q=read()
   result.textContent='You receive ~ '+amount(q.output)+currency
   floor.textContent='Minimum '+amount(q.minimum)+currency
   const {price,impact}=tradeDetails(data,buy,q)
   priceLabel.textContent=amount(price)+' XLM'
   impactLabel.textContent=impact===0n?'<0.01%':(Number(impact)/100).toFixed(2)+'%'
   impactLabel.className=impact>=500n?'impactAlert':''
   warning.hidden=impact<500n
   warning.textContent=warning.hidden?'':'High price impact. A smaller order will move the pool price less.'
   details.hidden=false
  }catch(err){result.textContent=err.message;floor.textContent=''}
 }
 if(id===orbit.sale)walletBatch({form,child,server,who,network,getAddress,signTransaction,run,connect:()=>run(async()=>{if(await connect())await openSale(id)})})
 const lookup=id===orbit.sale?batchLookup(form,child,server,who,()=>run(async()=>{if(await connect())await openSale(id)})):null
 function select(side){
  lookup?.(side)
  buy=side
  buyButton.setAttribute('aria-pressed',String(buy))
  sellButton.setAttribute('aria-pressed',String(!buy))
  caption.firstChild.textContent='You pay'
  payUnit.textContent=buy?'XLM':symbol
  input.value=buy?'1':holding===null?'1000000':format(holding/2n).replace(/\.?0+$/,'')||'0'
  available.textContent=holding===null?'':'Balance  '+amount(buy?balance:holding)+' '+payUnit.textContent
  quick.replaceChildren()
  presets.clear()
  const choices=buy?[1,5,10,25]:holding===null?[1000,10000,100000,1000000]:[25,50,75,100]
  for(const value of choices){
   const pct=!buy&&holding!==null
   const button=child(quick,'button',pct?value+'%':value.toLocaleString('en-US'))
   const n=pct?holding*BigInt(value)/100n:BigInt(value)*unit
   presets.set(button,n)
   button.onclick=()=>{
    preferred=button
    input.value=pct?format(n):String(value)
    update()
   }
  }
  submit.textContent=pending?'Check status':stale?'Refresh quote':holding===null?'Connect wallet':empty?'Get test XLM':buy?'Buy '+symbol:'Sell '+symbol
  update()
 }
 input.oninput=limit.onchange=update
 buyButton.onclick=()=>select(true)
 sellButton.onclick=()=>select(false)
 submit.onclick=()=>run(async()=>{
  if(pending||stale)return currentPage()
  if(holding===null){
   if(await connect())await openSale(id)
   return
  }
  if(empty)return fundWallet()
  const q=read()
  const side=buy?'Buy':'Sell'
  const owner=who
  const feedback={
   reload:currentPage,
   active:()=>form.isConnected!==false&&who===owner&&contract.contractId()===id,
   progress(message,hash){
    note('')
    submit.textContent=message
    showOrder('pending',message,hash)
   },
   async finish(res,hash){
    note('')
    if(res.status==='FAILED'){
     showOrder('failed',side+' failed',hash,'Review your quote before trying again.')
     submit.textContent=side+' '+symbol
     return
    }
    const output=res.returnValue&&scValToNative(res.returnValue)
    const paid=amount(q.n)+' '+(buy?'XLM':symbol)
    const received=typeof output==='bigint'?' → '+amount(output)+' '+(buy?symbol:'XLM'):''
    showOrder('confirmed',side+' confirmed',hash,paid+received)
    submit.textContent='Updating balances…'
    try{marketView.history(res,hash)}catch{/* Periodic sync retries history. */}
    try{
     const [next,tokens,xlm]=await Promise.all([view('info'),readContract(new Contract(data.asset),'holding',addr(owner)),nativeBalance(owner)])
     if(!feedback.active())return
     if(next.state!==1||next.asset!==data.asset||next.xlm!==data.xlm)throw Error()
     marketView.update(next)
     holding=tokens
     balance=xlm
     empty=balance===0n
     showBalance(owner,balance)
     stale=false
     select(buy)
     input.value=''
     update()
    }catch{
     stale=true
     hint.textContent='Trade confirmed. Refresh balances before trading again.'
     submit.textContent='Refresh balances'
    }
   }
  }
  try{
   await submitTransaction('swap',[addr(who),val(buy,'bool'),val(q.n,'i128'),val(q.minimum,'i128'),val(BigInt(Math.floor(Date.now()/1000)+120),'u64')],feedback)
  }catch(err){
   if(!pending){
    showOrder('failed','Order not submitted',null,err.message)
    submit.textContent=side+' '+symbol
   }else note('Confirmation delayed. Check status before trying again.')
  }finally{
   if(pending)submit.textContent='Check status'
  }
 })
 const order=child(form,'div',null,'orderNotice')
 form.insertBefore?.(order,submit)
 order.hidden=true
 order.setAttribute('role','status')
 function showOrder(state,title,hash,detail){
  order.hidden=false
  order.className='orderNotice '+state
  order.replaceChildren()
  child(order,'b',title)
  if(detail)child(order,'span',detail)
  if(hash){
   const link=child(order,'a','View transaction ↗')
   link.href='https://stellar.expert/explorer/testnet/tx/'+hash
   link.target='_blank'
   link.rel='noopener noreferrer'
  }
 }
 select(saved?.buy??true)
 if(saved){input.value=saved.value;limit.value=saved.limit;update()}
 return ()=>{
  if(busy||empty||pending)return
  stale=true
  hint.textContent='Pool changed. Refresh to review the new quote.'
  submit.textContent='Refresh quote'
 }
}

const walletSession='bidloom.testnet.wallet'
function setWallet(address){
 who=address
 $('wallet').title=address
 $('wallet').textContent=address.slice(0,5)+'…'+address.slice(-5)
 $('faucet').hidden=false
 try{globalThis.sessionStorage?.setItem(walletSession,address)}catch{}
}
async function restoreWallet(){
 if(who)return
 let timer
 try{
  const saved=globalThis.sessionStorage?.getItem(walletSession)
  if(!saved)return
  const authorized=async()=>{
   const {address,error}=await getAddress()
   if(error||address!==saved)return
   await network()
   return address
  }
  const address=await Promise.race([authorized(),new Promise(resolve=>{timer=setTimeout(resolve,1800)})])
  if(!address||who||globalThis.sessionStorage?.getItem(walletSession)!==address)return
  setWallet(address)
  nativeBalance(address).then(n=>showBalance(address,n)).catch(()=>{})
 }catch{/* A locked or unavailable wallet requires explicit connection. */}
 finally{clearTimeout(timer)}
}
async function connect(force=false){
 if(!force&&who&&(await getAddress()).address===who){
  await network()
  return true
 }
 const address=await chooseWallet()
 if(!address)return false
 setWallet(address)
 return true
}
async function openSale(id){
 if(!/^C[A-Z2-7]{55}$/.test(id))throw Error('Invalid sale address.')
 actions.replaceChildren()
 $('contractID').value=id
 contract=new Contract(id)
 pending=localStorage.getItem(key()+'.pending')
 if(pending)await check();else await refresh()
}
$('connectChain').onclick=()=>run(async()=>{
 if(!await connect())return
 await openSale($('contractID').value.trim())
})
async function factory(){
 const id=globalThis.VEIL_FACTORY
 if(!id)throw Error('Testnet factory unavailable.')
 if(!await connect())return
 note('')
 contract=new Contract(id)
 pending=localStorage.getItem(key()+'.pending')
 if(pending){await check();return}
 const config=await view('config')
 if(String(config.payment)!==Asset.native().contractId(net))throw Error('Unexpected factory payment asset.')
 return config
}
function phaseOf(s){
 const now=Math.floor(Date.now()/1000)
 if(s.state===1)return ['Trading',format(s.x)+' XLM in pool']
 if(s.state===2)return ['Cancelled','Refunds available']
 const date=t=>new Date(Number(t)*1000).toLocaleString()
 if(now<s.close)return ['Bidding','Closes '+date(s.close)]
 if(now<s.end)return ['Reveal','Ends '+date(s.end)]
 if(!s.lots||now>=s.expiry)return ['Unfunded','Ready to cancel']
 return ['Funding','Expires '+date(s.expiry)]
}
async function publicFactory(){
 const id=globalThis.VEIL_FACTORY
 if(!id)throw Error('Testnet factory unavailable.')
 const target=new Contract(id)
 const data=await readContract(target,'config')
 if(String(data.payment)!==Asset.native().contractId(net))throw Error('Unexpected factory payment asset.')
 return {target,count:data.count}
}
let filter='All'
const savedKey='veil.saved.'+globalThis.VEIL_FACTORY
let favorites=new Set()
try{favorites=savedMarkets(localStorage,savedKey)}catch{}
let board=[],archiveMode=false,reading=false,boardGeneration=0
function star(id){
 const control=document.createElement('button')
 control.className='bookmark'
 const paint=()=>{
  const active=favorites.has(id)
  control.textContent=active?'\u2605':'\u2606'
  control.setAttribute('aria-pressed',String(active))
  control.title=active?'Remove from saved':'Save launch'
  control.setAttribute('aria-label',control.title)
 }
 paint()
 control.onclick=()=>{
  const prev=favorites.has(id)
  if(prev)favorites.delete(id);else favorites.add(id)
  try{localStorage.setItem(savedKey,JSON.stringify([...favorites]))}
  catch{if(prev)favorites.add(id);else favorites.delete(id);note('Browser storage unavailable.');return}
  paint()
  if(filter==='Saved')drawBoard()
 }
 return control
}
function archiveView(){
 const {last,market}=snapshot()
 note('Live listings unavailable. Showing a recorded Testnet market.')
 const panel=child(actions,'section',null,'volumePanel')
 child(panel,'small','RECORDED  /  LEDGER '+last.ledger.toLocaleString('en-US'))
 child(panel,'h3','Veil Orbit · VORB / XLM')
 child(panel,'p',amount(market.x)+' XLM in the pool at this swap.')
 child(panel,'button','Open swap estimate').onclick=()=>$('swap').click()
 child(panel,'button','Verify recorded trades').onclick=()=>$('proof').click()
}
async function browse(){
 screen('Launches',browse)
 const generation=boardGeneration
 actions.className='listings board'
 ribbon($('tape'),child)
 const shortcuts=$('launchShortcuts')
 if(localRounds()&&shortcuts&&!shortcuts.querySelector?.('.roundLink'))roundLink(shortcuts,'Private bidding','bid')
 board=[archivedOrbit()]
 archiveMode=reading=true
 drawBoard()
 async function refreshBoard(){
  try{
   const rows=await loadListings()
   if(generation!==boardGeneration)return
   board=rows;archiveMode=false
  }catch{}finally{
   if(generation===boardGeneration){
    reading=false
    drawBoard()
   }
  }
 }
 if(globalThis.location)void refreshBoard()
 else await refreshBoard()
}
async function loadListings(){
 const results=[]
 const {target,count}=await publicFactory()
 for(let end=count;end>0;end-=6){
  const batch=await Promise.all(Array.from({length:Math.min(end,6)},async(_,i)=>{
   const index=end-1-i
   try{return {index,...await listing(target,index)}}catch{return {index}}
  }))
  results.push(...batch)
  
 }
 return results
}
function openListing(index){
 return run(async()=>{
  globalThis.history?.pushState(null,'','#launch/'+index)
  await preview(index)
  box.scrollIntoView?.({block:'start'})
 })
}
const localRounds=()=>globalThis.location?.origin==='http://localhost:4193'
function roundLink(parent,label,kind){
 const a=child(parent,'a',label,parent.className==='privacyNav'?'':'roundLink')
 a.href='#round/'+kind
}
async function openRound(kind){
 const refresh=()=>openRound(kind)
 screen(kind==='bid'?'Private bidding':kind==='pool'?'Private trade':localRounds()?'Live demo':'Pooled swap receipts',refresh)
 $('proof').setAttribute('aria-pressed','true')
 actions.className='listings dashboard privatePage roundPage'
 note('')
 const {roundPage}=await import('./round-page.mjs')
 const wallet={connect,sign:signTransaction,async check(account){
  await network()
  if(who!==account||(await getAddress()).address!==account)throw Error('Wallet changed. Reconnect.')
 }}
 roundPage({kind,root:actions,child,server,owner:who,wallet,connect,run,refresh,note,network,getAddress,signTransaction})
}
async function dashboard(page){
 if(page==='invite'){
  const refresh=()=>dashboard('invite')
  screen('Private bidding',refresh)
  if(invitation.disabled)return note('Private invitations are disabled in this distribution.')
  actions.className='listings dashboard privatePage'
  const {invitePage}=await import('./invite.mjs')
  const wallet={connect,sign:signTransaction,async check(account){
   await network()
   if(who!==account||(await getAddress()).address!==account)throw Error('Wallet changed. Reconnect.')
  }}
  return invitePage({root:actions,child,server,wallet,owner:who,note,run,refresh,deployment:invitation})
 }
 if(page==='private'){
  screen('Private round',()=>dashboard(page))
  actions.className='listings dashboard privatePage'
  return privatePage(actions,child,server,who,note)
 }
 if(page==='proof'){
  screen('Privacy proof',()=>dashboard(page))
  $('sectionTitle').textContent='Privacy'
  actions.className='listings dashboard proofPage'
  note('Reading the auction contract…')
  const view=boardGeneration
  {
   const links=child(actions,'nav',null,'privacyNav')
   links.setAttribute('aria-label','Privacy tools')
   const current=child(links,'a','Overview')
   current.href='#proof';current.setAttribute('aria-current','page')
   if(localRounds()){
    roundLink(links,'Private trade','pool')
    roundLink(links,'Private bid','bid')
   }
   roundLink(links,localRounds()?'Live demo':'Receipts','demo')
  }
  const pane=child(actions,'div',null,'proofBody')
  void proofPage(pane,child,server,msg=>{if(boardGeneration===view)note(msg)}).catch(()=>{if(boardGeneration===view)note('Could not read the recorded proofs.')})
  return
 }
 const stats=page==='analytics'
 screen(stats?'Analytics':'Pairs',()=>dashboard(page))
 actions.className='listings dashboard'
 note('Reading the Stellar Testnet factory...')
 if(!stats){
  const version=boardGeneration
  showPairs(actions,[archivedOrbit()],recordedMarket)
  note('Showing recorded reserves while checking Testnet.')
  void loadListings().then(rows=>{
   if(version!==boardGeneration)return
   if(rows.length&&rows.every(r=>!r.item))throw Error('No valid listings')
   showPairs(actions,rows,openListing,false,item=>recentSwaps(server,item.sale,item.asset))
   note(rows.some(r=>!r.item)?'Some listings could not be checked.':'')
  }).catch(()=>{if(version===boardGeneration)note('Live reserves unavailable. Recorded markets are for estimates only.')})
  return
 }
 let entries
 try{entries=await loadListings()}catch{return archiveView()}
 const failed=entries.filter(r=>!r.item).length
 const pools=entries.filter(r=>r.data?.state===1)

 for(const pool of pools){
  const index=initialHistory(pool.item.sale,pool.item.asset)
  if(index)Object.assign(pool,{trades:index.trades,start:index.start,sequence:index.through,gap:index.gap,cached:true})
 }
 showAnalytics(actions,entries,openListing)
 note('Checking swap history on Stellar Testnet...')
 const view=currentPage
 refreshVolumes(view,pools,entries,failed).catch(()=>{
  if(currentPage===view)note('Unable to update trading activity. Refresh to retry.')
 })
}
async function refreshVolumes(view,pools,entries,failed){
 let incomplete=0
 for(let i=0;i<pools.length;i+=3){
  if(currentPage!==view)return
  await Promise.all(pools.slice(i,i+3).map(async pool=>{
   try{
    const history=await recentSwaps(server,pool.item.sale,pool.item.asset)
    Object.assign(pool,history,{cached:false})
    if(history.gap)incomplete++
   }catch{incomplete++}
  }))
 }
 if(currentPage!==view)return
 const selected=actions.querySelector?.('.timeTabs [aria-pressed=true]')?.textContent
 showAnalytics(actions,entries,openListing,selected==='7D'?7:selected==='30D'?30:0)
 note(failed||incomplete?'Partial data. '+failed+' listings unavailable, '+incomplete+' markets with incomplete history.':'Stellar Testnet / Checked '+new Date().toLocaleTimeString())
}
function drawBoard(){
 if($('tools').hidden)return
 clocks=[]
 actions.replaceChildren()
 const phases=$('phases')
 for(const [index,label] of ['All','Bidding','Reveal','Funding','Trading','Cancelled','Saved'].entries()){
  const tab=phases.children[index]??child(phases,'button',label)
  tab.setAttribute('aria-pressed',String(filter===label))
  tab.onclick=()=>{filter=label;drawBoard()}
 }
 const missing=board.filter(x=>!x.item).length
 for(const entry of board)if(entry.data)entry.status=phaseOf(entry.data)[0]
 const items=selectMarkets(board,$('query').value,filter,$('sort').value,favorites)
 note(items.length+' of '+board.length+' launches'+(missing?' / '+missing+' unavailable. Refresh to retry.':''))
 const query=$('query').value.trim().toLowerCase()
 const records=recordedRounds.filter(r=>filter==='All'&&[r.title,r.symbol,r.sale,r.label].some(v=>v.toLowerCase().includes(query.replace(/^\$/,''))))
 $('boardCount').textContent=String(items.length+records.length)
 note((archiveMode?(reading?'Checking Testnet · Showing recorded data':'Recorded data · Live listings unavailable'):items.filter(r=>r.item).length+' factory launches')+(records.length?'  /  '+records.length+' archived rounds':'')+(missing?'  /  '+missing+' unavailable':''))
 if(!items.length&&!records.length){
  const empty=child(actions,'div',null,'empty')
  child(empty,'strong',filter==='Saved'&&!favorites.size?'Star a launch to save it here.':'No matching launches')
  if(board.length||query||filter!=='All')child(empty,'button','Clear filters').onclick=()=>{filter='All';$('query').value='';drawBoard()}
 }
 for(const {item,index,data,recorded} of items){
  const row=document.createElement('button')
  row.className='launchRow'
  if(!item){
   row.textContent='Launch #'+(index+1)+' unavailable · Retry'
   row.onclick=()=>run(()=>browse())
   actions.append(row);continue
  }
  const [phase,detail]=phaseOf(data)
  row.setAttribute('data-phase',phase)
  const name=document.createElement('strong');name.textContent=item.name
  row.append(name)
  const history=item.sale===orbit.sale?snapshot().trades:[]
  cover(row,child,marketArt(item,index),recorded?'Recorded':phase,history)
  const symbol=document.createElement('small')
  symbol.textContent='$'+item.ticker+' / XLM · '+(item.instant?'Instant':'Sealed')
  row.append(symbol)
  const meta=document.createElement('span');meta.className='meta'
  meta.textContent=(item.instant?'':data.bids+' bids · ')+detail
  row.append(meta)
  if(data.state===1){
   meta.textContent=amount(data.x)+' XLM in pool'
   const stats=child(row,'span',null,'valuation')
   child(stats,'small','Fully diluted value')
   child(stats,'b',amount(data.x*1000000000n*unit/data.y)+' XLM')
  }
  const foot=child(row,'span',null,'marketFoot')
  child(foot,'small','#'+(index+1)+'  /  '+item.sale.slice(0,5)+'...'+item.sale.slice(-4))
  child(foot,'b',recorded?'View market':data.state===1?'Trade':data.state===2?'View refunds':'View launch \u2192')
  if(data.state===0)countdown(row,phase==='Bidding'?data.close:phase==='Reveal'?data.end:phase==='Funding'?data.expiry:null)
  row.onclick=()=>recorded?recordedMarket():openListing(index)
  const wrapper=child(actions,'article',null,'boardCard')
  wrapper.append(row)
  wrapper.append(star(item.sale))
 }
 for(const r of records)roundCard(actions,child,r,round=>{
  location.hash=round.art==='tide'?'proof/escrow':round.art==='prism'?'proof/allocation':round.page
 })
 if(!localRounds()&&invitation&&!invitation.disabled&&filter==='All'&&!query)child(actions,'a','Private bidding · View invitation','invitationLink').href='#invite'
}
$('query').oninput=drawBoard
$('sort').onchange=drawBoard
async function listing(target,index){
 const item=await readContract(target,'listing',val(index,'u32'))
 const data=await readContract(new Contract(String(item.sale)),'info')
 if(String(data.xlm)!==Asset.native().contractId(net)||String(data.asset)!==String(item.asset)||String(data.creator)!==String(item.creator))throw Error('Sale does not match its factory listing.')
 markets.set(String(item.sale),{item,index,offset:0})
 return {item,data}
}
async function preview(index,offset=0){
 screen('Launch',()=>preview(index,offset))
 note('Checking Testnet listing…')
 const {target,count}=await publicFactory()
 if(!Number.isInteger(index)||index<0||index>=count)throw Error('Launch not found in this factory.')
 const {item,data}=await listing(target,index)
 const id=String(item.sale)
 markets.set(id,{item,index,offset})
 if(data.state===1){
  if(!who)await restoreWallet()
  if(who)return openSale(id)
  return market(id,data,null,null)
 }
 const [phase,detail]=phaseOf(data)
 $('contractID').value=id
 note(item.name+'  ·  $'+item.ticker)
 const panel=document.createElement('section')
 panel.className='salePanel'
 const title=document.createElement('strong')
 title.textContent=phase
 panel.append(title)
 for(const value of [detail,item.instant?'Instant market':data.bids+' bids · '+data.lots+' revealed lots',...(data.state===1?[format(data.y)+' tokens in pool']:[])]){
  const p=document.createElement('p');p.textContent=value;panel.append(p)
 }

 actions.append(panel)

 if(data.state===0)countdown(panel,phase==='Bidding'?data.close:phase==='Reveal'?data.end:phase==='Funding'?data.expiry:null)
 const link=document.createElement('a')
 link.href='https://stellar.expert/explorer/testnet/contract/'+id
 link.target='_blank';link.rel='noopener noreferrer'
 link.textContent='View contract '+id.slice(0,5)+'…'+id.slice(-5)+' ↗'
 actions.append(link)
 button(who?'Open my position':'Connect wallet',async()=>{if(await connect())await openSale(id)})
 
 button('Copy launch link',async()=>{
  const url=new URL(location.href)
  url.search='';url.hash='launch/'+index
  await navigator.clipboard.writeText(url.href)
  note(['localhost','127.0.0.1'].includes(url.hostname)?'Local link copied. It opens on this computer only.':'Launch link copied.')
 })
 button('Back to launches',()=>routeBrowse(offset))
 orbitReceipts(id)
}
function launchSuccess(id,hash){
 screen('Launch confirmed',()=>launchSuccess(id,hash))
 actions.className='creator'
 $('contractID').value=id
 note('')
 const panel=child(actions,'section',null,'builder launchDone')
 child(panel,'b','✓  Stellar Testnet')
 child(panel,'h2','Launch confirmed')
 child(panel,'p','Your token is listed on the launch board.')
 child(panel,'code',id)
 const link=child(panel,'a','View transaction ↗')
 link.href='https://stellar.expert/explorer/testnet/tx/'+hash
 link.target='_blank';link.rel='noopener noreferrer'
 child(panel,'button','Open launch →','buildPrimary').onclick=()=>run(async()=>{
  const {target,count}=await publicFactory()
  for(let i=count-1;i>=Math.max(0,count-10);i--){
   const item=await readContract(target,'listing',val(i,'u32'))
   if(String(item.sale)===id){
    globalThis.history?.pushState(null,'','#launch/'+i)
    return preview(i)
   }
  }
  return openSale(id)
 })
 child(panel,'button','All launches','buildBack').onclick=()=>run(()=>routeBrowse())
}
function createPage(){
 screen('Create launch',createPage)
 actions.className='creator'
 note('')
 const main=child(actions,'section',null,'builder')
 box.scrollIntoView?.({block:'start'})
 const aside=child(actions,'aside',null,'launchPreview')
 const steps=child(main,'div',null,'buildSteps')
 const stepNames=['Setup','Review','Wallet']
 const stepsList=stepNames.map((label,i)=>child(steps,'span',(i+1)+'  '+label))
 const setStep=n=>stepsList.forEach((el,i)=>el.setAttribute('aria-current',i===n?'step':'false'))
 setStep(0)
 const setup=child(main,'div',null,'setupFields')
 child(setup,'h2','Token details')
 const fields=child(setup,'div',null,'tokenFields')
 function input(parent,label,placeholder,value=''){
  const wrap=child(parent,'label')
  const text=child(wrap,'span',label)
  const el=child(wrap,'input')
  el.placeholder=placeholder
  el.value=value
  el.autocomplete='off'
  return {text,el}
 }
 const name=input(fields,'Token name','e.g. Moon Garden').el
 const ticker=input(fields,'Ticker','MOON').el
 ticker.maxLength=10
 ticker.spellcheck=false
 child(setup,'h3','Launch type')
 const modes=child(setup,'div',null,'launchModes')
 const choices=['Sealed auction','Instant market'].map((title,i)=>{
  const b=child(modes,'button')
  child(b,'b',title)
  child(b,'span',i?'Open trading with your first buy.':'Collect hidden bids, then reveal.')
  return b
 })
 if(localRounds())roundLink(setup,'Try private bidding · VCLM test round →','bid')
 const terms=input(setup,'Minutes per phase','10','10')
 const presets=child(setup,'div',null,'launchPresets')
 const help=child(setup,'p',null,'launchHelp')
 const error=child(setup,'div',null,'launchError')
 error.setAttribute('role','alert')
 const review=child(setup,'button','Review launch →','buildPrimary')
 const cancel=child(setup,'button','Back to launches','buildBack')
 cancel.onclick=()=>run(()=>routeBrowse())
 child(aside,'h3','Launch preview')
 const art=child(aside,'div',null,'previewArtwork')
 const badge=child(art,'span',null,'previewBadge')
 const identity=child(aside,'div',null,'previewIdentity')
 const title=child(identity,'b')
 const symbol=child(identity,'span')
 const breakdown=child(aside,'div',null,'buildCosts')
 const fee=child(aside,'p',null,'launchHelp')
 const confirm=child(main,'div',null,'launchConfirm')
 confirm.hidden=true
 let instant=false,index=0
 const amounts=['10','1']
 function row(root,label,value){
  const line=child(root,'div',null,'costLine')
  child(line,'span',label)
  child(line,'b',value)
 }
 function termsValue(){
  const raw=terms.el.value.trim()
  if(instant){
   let n
   try{n=parseAmount(raw)}catch{throw Error('Enter a first buy in XLM with up to 7 decimal places.')}
   if(n<unit||n>999999900n*unit)throw Error('Enter between 1 and 999,999,900 test XLM.')
   return n
  }
  if(!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>1440)throw Error('Use 1 to 1,440 whole minutes per phase.')
  return Number(raw)
 }
 function update(){
  error.textContent=''
  const sym=ticker.value.trim().toUpperCase()
  title.textContent=name.value.trim()||'Your token'
  symbol.textContent='$'+(sym||'TICKER')+' / XLM'
  badge.textContent=instant?'Instant market':'Sealed auction'
  art.style.backgroundImage=artwork(marketArt({ticker:sym},index))
  breakdown.replaceChildren()
  row(breakdown,'Supply','1,000,000,000')
  let n
  try{n=termsValue()}catch{}
  for(const b of presets.children)b.setAttribute('aria-pressed',String(b.value===terms.el.value))
  if(instant){
   row(breakdown,'Permanent liquidity','100 XLM')
   row(breakdown,'First buy',n?amount(n)+' XLM':'—')
   row(breakdown,'You receive',n?amount(quote(100n*unit,1000000000n*unit,n))+' '+(sym||'tokens'):'—')
   row(breakdown,'Total at launch',n?amount(n+100n*unit)+' XLM':'—')
   fee.textContent='Test XLM only. Network fees are extra.'
  }else{
   row(breakdown,'Bidding',n?n+' min':'—')
   row(breakdown,'Reveal',n?n+' min':'—')
   row(breakdown,'At launch','Network fees only')
   fee.textContent='Opening the pool later requires a separate 100 test XLM contribution.'
  }
 }
 function mode(next){
  instant=next
  choices.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===Number(instant))))
  terms.text.textContent=instant?'First buy (test XLM)':'Minutes per phase'
  terms.el.inputMode=instant?'decimal':'numeric'
  terms.el.value=amounts[Number(instant)]
  help.textContent=instant?'100 test XLM stays in the pool permanently.':'Bidding and reveal each last this long. Use 1 minute for a quick test.'
  presets.replaceChildren()
  for(const n of instant?[1,5,10,25]:[1,10,30,60]){
   const b=child(presets,'button',n+(instant?' XLM':' min'))
   b.value=String(n)
   b.onclick=()=>{terms.el.value=b.value;terms.el.oninput()}
  }
  update()
 }
 choices.forEach((b,i)=>b.onclick=()=>mode(!!i))
 name.oninput=update
 ticker.oninput=()=>{ticker.value=ticker.value.toUpperCase();update()}
 terms.el.oninput=()=>{amounts[Number(instant)]=terms.el.value;update()}
 mode(false)
 if(globalThis.location)publicFactory().then(r=>{if(art.isConnected){index=r.count;art.style.backgroundImage=artwork(marketArt({ticker:ticker.value.trim().toUpperCase()},index))}}).catch(()=>{})
 review.onclick=()=>{
  const title=name.value.trim(),sym=ticker.value.trim().toUpperCase()
  function invalid(el,message){error.textContent=message;el.focus?.()}
  if(!title||new TextEncoder().encode(title).length>48)return invalid(name,'Enter a token name up to 48 UTF-8 bytes.')
  if(!/^[A-Z0-9]{2,10}$/.test(sym))return invalid(ticker,'Use 2–10 letters or digits for the ticker.')
  let n
  try{n=termsValue()}catch(err){return invalid(terms.el,err.message)}
  const first=instant?n:0n,minutes=instant?10:n
  update()
  setup.hidden=true
  confirm.hidden=false
  confirm.replaceChildren()
  setStep(1)
  const heading=child(confirm,'h2','Review launch')
  row(confirm,'Token',title+' ($'+sym+')')
  row(confirm,'Network','Stellar Testnet')
  row(confirm,'Type',badge.textContent)
  row(confirm,instant?'Total before fees':'Bidding + reveal',instant?amount(first+100n*unit)+' XLM':minutes+' + '+minutes+' min')
  const prompt=child(confirm,'p',instant?'The 100 XLM liquidity deposit is permanent.':'Funding the pool later requires 100 test XLM.','launchHelp')
  const next=child(confirm,'button',who?'Check wallet →':'Connect wallet →','buildPrimary')
  const edit=child(confirm,'button','Edit launch','buildBack')
  edit.onclick=()=>{confirm.hidden=true;setup.hidden=false;setStep(0);note('');name.focus?.()}
  next.focus?.()
  next.onclick=()=>run(async()=>{
   if(!await factory())return
   if(next.isConnected===false)return
   const owner=who
   const balance=await nativeBalance(owner)
   showBalance(owner,balance)
   const cost=instant?first+100n*unit:0n
   if(balance<=cost){
    prompt.textContent='Balance '+amount(balance)+' XLM. You need more than '+amount(cost)+' test XLM to cover the launch and fees.'
    next.textContent='Check balance again'
    return
   }
   setStep(2)
   heading.textContent='Confirm in wallet'
   prompt.textContent='Creator '+owner+' · Balance '+amount(balance)+' test XLM. You will review the network fee in your wallet.'
   next.textContent='Sign testnet launch'
   const nonce=crypto.getRandomValues(new Uint8Array(32))
   next.onclick=()=>run(async()=>{
    if(who!==owner)throw Error('Wallet changed. Edit and review again.')
    next.textContent='Waiting for confirmation…'
    try{await send('launch',addr(owner),val(title,'string'),val(sym,'string'),val(BigInt(minutes*60),'u64'),val(first,'i128'),bytes(nonce))}
    finally{next.textContent=pending?'Check launch status':'Sign testnet launch'}
   })
  })
 }
}


function child(parent,type,text,cls=''){
 const el=document.createElement(type)
 el.className=cls
 if(text!==null)el.textContent=text
 parent.append(el)
 return el
}
function countdown(parent,deadline){
 if(!deadline)return
 const timer=child(parent,'time',remaining(deadline))
 timer.dateTime=new Date(Number(deadline)*1000).toISOString()
 timer.title=new Date(Number(deadline)*1000).toLocaleString()
 clocks.push({timer,deadline})
}
async function nativeBalance(owner){
 try{return await readContract(new Contract(Asset.native().contractId(net)),'balance',addr(owner))}
 catch(e){if(e.message.startsWith('Account not found on Stellar Testnet'))return 0n;throw e}
}
function showBalance(owner,n){
 if(owner!==who)return
 $('faucet').hidden=n>0n
 $('wallet').textContent=amount(n)+' XLM · '+owner.slice(-5)
}
async function portfolio(bidsOnly=false){
 if(!await connect())return
 if(globalThis.location?.hash)globalThis.history.replaceState(null,'','#launches')
 screen(bidsOnly?'My bids':'Portfolio',()=>portfolio(bidsOnly))
 actions.className='portfolio listings'
 const owner=who
 note('Reading your Testnet positions…')
 const [balance,{target,count}]=await Promise.all([nativeBalance(owner),publicFactory()])
 showBalance(owner,balance)
 const rows=[]
 let missed=0
 for(let end=count;end>0;end-=4){
  await Promise.all(Array.from({length:Math.min(end,4)},async(_,i)=>{
   const index=end-i-1
   try{
    const {item,data}=await listing(target,index)
    const [record,holding]=await Promise.all([
     readContract(new Contract(item.sale),'bid',addr(owner)),
     readContract(new Contract(item.asset),'holding',addr(owner))
    ])
    const p=position(data,record,holding,owner)
    if(p&&(!bidsOnly||record))rows.push({item,p,index,record,data})
   }catch{missed++}
  }))
  if(end>4)note('Checked '+(count-end+4)+' of '+count+' launches…')
 }
 if(who!==owner)return
 rows.sort((a,b)=>a.p.priority-b.p.priority||Number(a.p.deadline??Infinity)-Number(b.p.deadline??Infinity)||b.index-a.index)
 note(missed?'Partial totals. '+missed+' launches could not be read. Refresh to retry.':'Stellar Testnet · '+owner.slice(0,6)+'…'+owner.slice(-5))
 const total=key=>rows.reduce((sum,row)=>sum+row.p[key],0n)
 for(const [label,n] of [['Wallet balance',balance],['Locked in bids',total('locked')],['Claimable refunds',total('refund')]]){
  const tile=child(actions,'div',null,'summaryTile')
  child(tile,'span',label)
  child(tile,'b',amount(n)+' XLM')
 }
 if(bidsOnly)privateLink(actions,child,owner)
 const links=child(actions,'div',null,'walletLinks')
 const account=child(links,'a','View account ↗')
 account.href='https://stellar.expert/explorer/testnet/account/'+owner
 account.target='_blank';account.rel='noopener noreferrer'
 child(links,'button','Copy address').onclick=()=>run(async()=>{await navigator.clipboard.writeText(owner);note('Public address copied.')})
 child(links,'button','Disconnect').onclick=()=>run(async()=>{
  try{globalThis.sessionStorage?.removeItem(walletSession)}catch{}
  who=contract=sale=bid=pending=null
  $('wallet').textContent='Connect wallet'
  $('wallet').title=''
  $('faucet').hidden=true
  await browse()
 })
 if(!rows.length&&!missed)line(bidsOnly?'No factory bids from this wallet yet.':'No positions yet. Launches you create, bids and token holdings will appear here.')
 for(const {item,p,record,data} of rows){
  const row=child(actions,'button',null,'positionRow')
  row.setAttribute('data-urgent',String(p.priority<2))
  const heading=child(row,'span',null)
  child(heading,'strong',item.name)
  child(heading,'small','$'+item.ticker+(p.created?' · Creator':''))
  const details=child(row,'span',null)
  if(record){
   child(details,'small',record.lots?record.lots+' lots revealed':data.state===0&&Date.now()/1000<Number(data.end)?'Bid size hidden':'Unrevealed')
   if(record.claimed)child(details,'small','Claimed')
   if(!record.lots&&data.state===0&&Date.now()/1000<Number(data.end)){
    const saved=localStorage.getItem(['veil.testnet',item.sale,owner].join('.'))
    child(details,'small',saved?'Backup on this browser':'Bring your backup file')
   }
  }
  child(details,'small',amount(p.holding)+' '+item.ticker+' held')
  if(p.locked)child(details,'small',amount(p.locked)+' XLM deposited')
  if(p.tokens)child(details,'small',amount(p.tokens)+' '+item.ticker+' to claim')
  if(p.refund)child(details,'small',amount(p.refund)+' XLM refund')
  const action=child(row,'span',null)
  child(action,'b',p.action+' →')
  countdown(action,p.deadline)
  row.onclick=()=>run(async()=>{if(await connect())await openSale(item.sale)})
 }
}
$('myBids').onclick=()=>run(()=>portfolio(true))
$('portfolio').onclick=()=>run(portfolio)

const routeBrowse=(offset=0)=>{
 if(globalThis.location&&location.hash!=='#launches')history.pushState(null,'','#launches')
 return browse(offset)
}
$('discover').onclick=()=>run(routeBrowse)
for(const page of ['pairs','analytics','proof'])$(page).onclick=()=>run(()=>{
 if(globalThis.location?.hash!=='#'+page)globalThis.history?.pushState(null,'','#'+page)
 return dashboard(page)
})
$('newSale').onclick=()=>run(()=>{if(globalThis.location&&location.hash!=='#create')history.pushState(null,'','#create');createPage()})
$('contractID').oninput=()=>{if($('sectionTitle').textContent==='Your position')actions.replaceChildren()}
$('reload').onclick=()=>run(()=>currentPage())
$('wallet').onclick=async()=>{
 try{
 const previous=who
 if(!await connect(true))return
 const selected=who
 if(previous&&previous!==who){pending=null;await browse()}
 const balance=await nativeBalance(selected)
 if(who!==selected)return
 showBalance(selected,balance)
 $('wallet').title=who
 if(actions.className==='market listings'||actions.className.includes('privatePage'))await run(()=>currentPage())
 }catch(error){note(error.message||'Wallet connection failed.')}
}
async function fundWallet(){
 const owner=who
 if(!owner||!/^G[A-Z2-7]{55}$/.test(owner)||(await getAddress()).address!==owner)throw Error('Reconnect the wallet you want to fund.')
 await network()
 let balance=await nativeBalance(owner)
 if(balance===0n){
  note('Requesting free test XLM from Stellar Friendbot...')
  let response
  try{
   response=await fetch('https://friendbot.stellar.org/?addr='+encodeURIComponent(owner),{signal:AbortSignal.timeout(20000),referrerPolicy:'no-referrer'})
  }catch{}
  for(let i=0;i<6;i++){
   balance=await nativeBalance(owner)
   if(balance>0n)break
   if(response?.status===429)throw Error('Friendbot is rate limited. Try again later.')
   await new Promise(resolve=>setTimeout(resolve,1500))
  }
  if(!balance)throw Error('Funding is unconfirmed. Refresh your balance before trying again.')
 }
 showBalance(owner,balance)
 if(actions.className==='market listings'||actions.className==='portfolio listings')await currentPage()
 note('Wallet funded with '+amount(balance)+' test XLM.')
}
$('faucet').onclick=()=>run(fundWallet)
$('guide').onclick=()=>$('rules').showModal()
$('explorer').href='https://stellar.expert/explorer/testnet/contract/'+globalThis.VEIL_FACTORY
function home(){
 screen('Swap',home)
 note('')
 swapHome(actions,{
  fetchPool:async()=>{
   const {target}=await publicFactory()
   const {item,data}=await listing(target,1)
   if(item.sale!==orbit.sale)throw Error('Different Testnet deployment')
   return data
  },
  review:q=>{draft=q;return openListing(1)},
  showMarkets:()=>$('pairs').click()
 })
}
$('swap').onclick=()=>run(()=>{
 if(location.hash!=='#swap')history.pushState(null,'','#swap')
 home()
})
function route(){
 const page=globalThis.location.hash.slice(1)
 if(page==='proof/escrow'||page==='proof/allocation')return run(async()=>{
  const ready=dashboard('proof')
  const target=$(page.split('/')[1]+'Record')
  if(target){target.tabIndex=-1;target.focus();target.scrollIntoView({block:'start'})}
  await ready
 })
 if(page==='round/demo')return run(()=>openRound('demo'))
 if(localRounds()&&/^round\/(pool|bid|demo)$/.test(page))return run(()=>openRound(page.split('/')[1]))
 if(page==='create')return run(createPage)
 if(page==='swap')return run(home)
 if(!page||page==='launches')return run(browse)
 if(['pairs','analytics','proof','private','invite'].includes(page))return run(()=>dashboard(page))
 const match=globalThis.location.hash.match(/^#launch\/(\d{1,10})$/)
 return run(match?()=>preview(Number(match[1])):routeBrowse)
}
globalThis.addEventListener?.('hashchange',route)
if(globalThis.location)restoreWallet().then(route)


