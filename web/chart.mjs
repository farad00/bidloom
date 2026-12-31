import {initialHistory} from './sync.mjs'
import {savedSwaps,mergeTrades,decodeSwap} from './history.mjs'
import {amount} from './portfolio.mjs'
function el(parent,tag,cls,text){
 const node=document.createElement(tag)
 node.className=cls
 if(text!==undefined)node.textContent=text
 parent.append(node)
 return node
}
const day=t=>new Date(t*1000).toLocaleDateString([],{month:'short',day:'numeric'})
const clock=t=>new Date(t*1000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})
export function mountHistory(parent,info,server,id,asset,symbol,owner,load,reserves,onChange){
 const chart=el(info,'div','chartBox')
 info.querySelector('.pair').after(chart)
 let draw,latestRows
 el(chart,'p','chartEmpty','Loading price history...')
 import('./price.mjs').then(({mountPrice})=>{
  if(!chart.isConnected)return
  chart.replaceChildren()
  draw=mountPrice(chart,symbol)
  if(latestRows)draw(latestRows)
 }).catch(()=>{chart.textContent='Chart unavailable. Refresh to retry.'})
 const section=el(parent,'section','trades')
 const head=el(section,'div','tradeHead')
 el(head,'h3','','Recent swaps')
 const filter=el(head,'button','','My trades')
 filter.hidden=!owner
 const status=el(section,'small','tradeStatus','Reading Stellar Testnet...')
 const summary=el(section,'div','tradeSummary')
 const list=el(section,'div','tradeList')
 const ranges=el(chart.parentElement,'div','periods')
 chart.before(ranges)
 let mine=false,rows=[],hours=0
 for(const [title,n] of [['1H',1],['24H',24],['7D',168],['All',0]]){
  const choice=el(ranges,'button','',title)
  choice.setAttribute('aria-pressed',String(n===0))
  choice.onclick=()=>{
   hours=n
   for(const button of ranges.children)button.setAttribute('aria-pressed',String(button===choice))
   render()
  }
 }
 let lastView=''

 function render(){
  filter.setAttribute('aria-pressed',String(mine))
  list.replaceChildren()
  const windowed=rows.filter(t=>!hours||t.time>=Date.now()/1000-hours*3600)
  const visible=windowed.filter(t=>!mine||t.trader===owner)
  lastView=windowed.map(t=>t.hash).join(',')
  if(!latestRows||latestRows.length!==windowed.length||windowed.some((t,i)=>t.hash!==latestRows[i].hash)){
   latestRows=windowed
   draw?.(windowed)
  }
  summary.replaceChildren()
  if(!visible.length){el(list,'p','',mine?'No trades from this wallet in this period.':'No swaps in this period.');return}
  const buys=visible.filter(t=>t.buy).length,sells=visible.length-buys
  el(summary,'span','positive',buys+' '+(buys===1?'buy':'buys'))
  el(summary,'span','negative',sells+' '+(sells===1?'sell':'sells'))
  el(summary,'span','',amount(visible.reduce((sum,t)=>sum+t.xlm,0n))+' XLM traded')
  if(mine){
   const net=visible.reduce((sum,t)=>sum+(t.buy?t.tokens:-t.tokens),0n)
   el(summary,'span','',(net<0n?'-':'+')+amount(net<0n?-net:net)+' '+symbol+' net traded')
  }
  const header=el(list,'div','tradeRow tradeLabels')
  for(const name of ['Time','Side','XLM',symbol,'Trader'])el(header,'span','',name)
  for(const t of visible){
   const row=el(list,'a','tradeRow')
   row.target='_blank';row.rel='noopener noreferrer'
   row.href='https://stellar.expert/explorer/testnet/tx/'+t.hash
   row.title='Ledger '+t.ledger+' / '+new Date(t.time*1000).toLocaleString()
   const date=el(row,'span','swapTime',clock(t.time))
   el(date,'small','',day(t.time))
   el(row,'b',t.buy?'positive':'negative',t.buy?'Buy':'Sell')
   el(row,'span','',amount(t.xlm))
   el(row,'span','',amount(t.tokens))
   el(row,'span','trader',(t.trader===owner?'You':t.trader.slice(0,4)+'...'+t.trader.slice(-4))+' \u2197')
  }
 }
 filter.onclick=()=>{mine=!mine;render()}
 rows=mergeTrades(initialHistory(id,asset)?.trades??[],savedSwaps(id,asset))
 if(rows.length){
  status.textContent='Verified archive / checking recent swaps...'
  render()
 }

 let timer,version=0,confirmedLedger=0
 async function sync(){
  const request=++version
  if(!section.isConnected)return
  try{
   if(document.hidden)return
   const {trades,sequence,start,gap,checked,latest}=await load(server,id,asset)
   if(!section.isConnected||version!==request)return
   status.textContent=(gap?'Partial coverage / ':'')+'Ledgers '+start+' to '+sequence+' / Checked '+clock(checked/1000)
   if(latest&&latest.ledger>=confirmedLedger&&!gap&&(latest.x!==reserves.x||latest.y!==reserves.y))onChange()
   rows=mergeTrades(trades,rows)
   const view=rows.filter(t=>!hours||t.time>=Date.now()/1000-hours*3600).map(t=>t.hash).join(',')
   if(view!==lastView||!list.children.length)render()
  }catch{
   if(version!==request)return
   if(!rows.length&&!latestRows)chart.querySelector('.chartEmpty')?.replaceChildren('Waiting for confirmed swap history...')
   status.textContent=rows.length?'Showing earlier swaps. Retrying shortly.':'Swap history unavailable. Retrying shortly.'
  }finally{
   if(section.isConnected&&version===request)timer=setTimeout(sync,30000)
  }
 }
 if(load)sync()
 else status.textContent='Recorded Testnet swaps'
 return (res,hash)=>{
  if(!section.isConnected||!load)return
  clearTimeout(timer)
  version++
  confirmedLedger=res.ledger
  try{
   const trade=decodeSwap(res,id,asset,hash)
   if(trade){
    rows=mergeTrades([trade],rows)
    render()
   }
  }catch{/* The history index will supply the trade if metadata is unavailable. */}
  status.textContent='Confirmed in ledger '+res.ledger+' · Updating history…'
  timer=setTimeout(sync,5500)
 }
}
