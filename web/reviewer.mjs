import './polyfill.js'
import {archivedOrbit} from './launch-board.mjs'
import './factory.js'
import {rpc,Contract,Networks,Asset,nativeToScVal} from '@stellar/stellar-sdk'
import {proofPage} from './proof.mjs'
import {showPairs,showAnalytics} from './analytics.mjs'
import {mountHistory} from './chart.mjs'
import {recentSwaps,initialHistory} from './sync.mjs'
import {ledgerRead} from './ledger.mjs'
import {amount} from './portfolio.mjs'

const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:15000})
const factory=new Contract(globalThis.VEIL_FACTORY)
const native=Asset.native().contractId(Networks.TESTNET)
const $=id=>document.getElementById(id)
function child(parent,tag,text,cls=''){
 const element=document.createElement(tag)
 element.className=cls
 if(text!=null)element.textContent=text
 parent.append(element)
 return element
}
function explorer(parent,id,label){
 const a=child(parent,'a',label+' ↗')
 a.href='https://stellar.expert/explorer/testnet/contract/'+id
 a.rel='noopener noreferrer'
 a.target='_blank'
}
async function listing(index){
 const item=await ledgerRead(server,factory,'listing',nativeToScVal(index,{type:'u32'}))
 const data=await ledgerRead(server,new Contract(item.sale),'info')
 if(data.asset!==item.asset||data.creator!==item.creator||data.xlm!==native)throw Error('Invalid listing')
 return {item,data,index}
}
const open=index=>{location.hash='launch/'+index}
$('skip').onclick=e=>{e.preventDefault();$('chain').focus()}
async function render(){
 const page=location.hash.slice(1)
 const match=page.match(/^launch\/(\d{1,10})$/)
 const view=match?'launch':['analytics','pairs'].includes(page)?page:'proof'
 document.title=({launch:'Market',analytics:'Analytics',pairs:'Pairs',proof:'Proofs'})[view]+' | Bidloom'
 $('mainNav').dataset.page=view
 $('sectionTitle').setAttribute('aria-level',view==='proof'?'2':'1')
 const root=$('ops').cloneNode(false)
 $('ops').replaceWith(root)
 root.className=view==='launch'?'market listings':'listings dashboard'+(view==='proof'?' proofPage':'')
 const note=text=>{if(root.isConnected)$('status').textContent=text}
 for(const b of $('mainNav').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.id===view))
 $('sectionTitle').textContent=({proof:'Privacy proofs',pairs:'Pairs',analytics:'Analytics',launch:'Market'})[view]
 note('Checking Stellar Testnet…')
 try{
  if(view==='proof')return await proofPage(root,child,server,note)
  if(view==='pairs'){
   showPairs(root,[archivedOrbit()],open,true)
   note('Showing recorded reserves while checking Testnet.')
  }
  const {count,payment}=await ledgerRead(server,factory,'config')
  if(payment!==native)throw Error('Invalid payment asset')
  if(match){
   const index=Number(match[1])
   if(index>=count)throw Error('Unknown launch')
   const {item,data}=await listing(index)
   if(!root.isConnected)return
   $('sectionTitle').textContent=item.name
   const info=child(root,'section',null,'marketInfo')
   info.style.gridColumn='1 / -1'
   child(info,'h3',item.ticker+' / XLM','pair')
   if(data.state===1){
    for(const [label,n] of [['XLM in pool',data.x],[item.ticker+' in pool',data.y]]){
     const row=child(info,'div',null,'marketStat')
     child(row,'span',label)
     child(row,'b',amount(n))
    }
    mountHistory(root,info,server,item.sale,item.asset,item.ticker,null,recentSwaps,data,()=>note('Pool changed. Refresh for current reserves.'))
   }else child(info,'p','This launch has no active market.')
   explorer(info,item.sale,'Market contract on Stellar Expert')
   note('Read-only market history')
   return
  }
  const rows=[]
  for(let end=count;end>0&&root.isConnected;end-=6){
   rows.push(...await Promise.all(Array.from({length:Math.min(end,6)},(_,i)=>listing(end-1-i).catch(()=>({index:end-1-i})))))
  }
  if(view==='analytics'){
   await Promise.all(rows.filter(r=>r.data?.state===1).map(async r=>{
    const {sale,asset}=r.item
    try{Object.assign(r,await recentSwaps(server,sale,asset))}
    catch{Object.assign(r,initialHistory(sale,asset)??{},{cached:true})}
   }))
   showAnalytics(root,rows,open)
  }else showPairs(root,rows,open,true)
  note(rows.some(r=>!r.item||r.cached||r.gap)?'Some history or listings may be incomplete.':'Stellar Testnet · Read only')
 }catch{
  if(!root.isConnected)return
  if(view==='pairs')return note('Live reserves unavailable. Showing the recorded market.')
  if(match&&Number(match[1])===1){
   const {item,data,ledger}=archivedOrbit()
   root.replaceChildren()
   $('sectionTitle').textContent=item.name
   const info=child(root,'section',null,'marketInfo')
   info.style.gridColumn='1 / -1'
   child(info,'h3',item.ticker+' / XLM','pair')
   mountHistory(root,info,server,item.sale,item.asset,item.ticker,null,null,data,()=>{})
   explorer(info,item.sale,'Market contract on Stellar Expert')
   return note('Recorded Testnet market at ledger '+ledger.toLocaleString('en-US')+' · Live reserves unavailable.')
  }
  note('Could not verify this view on Stellar Testnet. Refresh to retry.')
 }
}
explorer($('footer'),factory.contractId(),'Factory on Stellar Expert')
for(const b of $('mainNav').querySelectorAll('button'))b.onclick=()=>{location.hash=b.id}
$('reload').onclick=render
window.addEventListener('hashchange',render)
render()
