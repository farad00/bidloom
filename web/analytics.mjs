import {amount} from './portfolio.mjs'
import {unit} from './math.mjs'

export function statistics(listings,days=0,now=Date.now()){
 const complete=listings.filter(r=>r.item)
 const markets=complete.filter(r=>r.data.state===1)
 const start=days?Date.UTC(new Date(now).getUTCFullYear(),new Date(now).getUTCMonth(),new Date(now).getUTCDate()-days+1):0
 const trades=new Map()
 for(const row of markets)for(const t of row.trades??[]){
  if(t.time*1000>=start&&t.time*1000<=now)trades.set(t.hash,{...t,ticker:row.item.ticker,index:row.index})
 }
 const swaps=[...trades.values()].sort((a,b)=>b.time-a.time)
 const first=start||Math.floor((swaps.at(-1)?.time*1000||now)/86400000)*86400000
 const span=Math.floor((now-first)/86400000)+1
 const step=Math.ceil(span/30)
 const bins=Array.from({length:Math.ceil(span/step)},(_,i)=>({date:first+i*step*86400000,xlm:0n,count:0}))
 for(const t of swaps){
  const bin=bins[Math.floor((t.time*1000-first)/86400000/step)]
  bin.xlm+=t.xlm;bin.count++
 }
 return {markets,swaps,bins,step,volume:swaps.reduce((sum,t)=>sum+t.xlm,0n),
  liquidity:markets.reduce((sum,r)=>sum+r.data.x,0n),traders:new Set(swaps.map(t=>t.trader)).size,
  creators:new Set(complete.map(r=>r.item.creator)).size,closed:complete.filter(r=>r.data.state===2).length,
  active:complete.filter(r=>r.data.state===0).length,missing:listings.length-complete.length}
}

function add(root,tag,text='',cls=''){
 const el=document.createElement(tag)
 el.textContent=text;el.className=cls;root.append(el);return el
}
const date=ms=>new Date(ms).toLocaleDateString('en',{month:'short',day:'numeric',timeZone:'UTC'})
function tiles(root,values){
 const block=add(root,'div','','metrics')
 for(const [label,value,foot] of values){
  const card=add(block,'section')
  add(card,'span',label);add(card,'b',value);add(card,'small',foot)
 }
}
function pairs(root,markets,open,showVolume,trades){
 const table=add(root,'div','','pairBoard')
 if(!markets.length){add(table,'p','No trading pools found.');return}
 const heads=add(table,'div','','pairLine pairHeads')
 for(const col of ['Pair','Price per 1M','Pool XLM',showVolume?'Volume':'FDV in XLM',''])add(heads,'span',col)
 const totals=new Map()
 for(const trade of trades??[])totals.set(trade.index,(totals.get(trade.index)??0n)+trade.xlm)
 const volume=r=>totals.get(r.index)??0n
 const score=r=>showVolume?volume(r):r.data.x
 for(const r of [...markets].sort((a,b)=>score(a)>score(b)?-1:score(a)<score(b)?1:0)){
  const {item,data,index}=r
  const row=add(table,'button','','pairLine')
  const name=add(row,'span')
  add(name,'b',item.ticker+' / XLM')
  add(name,'small',item.name+' #'+(index+1))
  const values=[amount(data.x*1000000n*unit/data.y)+' XLM',amount(data.x),showVolume?(r.trades?amount(volume(r))+' XLM':'Unavailable'):amount(data.x*1000000000n*unit/data.y)]
  values.forEach((value,i)=>{
   const cell=add(row,'span',value)
   cell.dataset.label=heads.children[i+1].textContent
  })
  add(row,'b','Trade \u2192')
  row.onclick=()=>open(index)
 }
}
export {showPairs} from './pairs.mjs'
const countLabel=(n,label)=>n+" "+label+(n===1?"":"s")
export function showAnalytics(root,listings,open,days=0){
 root.replaceChildren()
 const s=statistics(listings,days)
 const head=add(root,'div','','metricHeader')
 add(head,'h3','Trading activity')
 const tabs=add(head,'div','','timeTabs')
 for(const [label,value] of [['7D',7],['30D',30],['All indexed',0]]){
  const b=add(tabs,'button',label)
  b.setAttribute('aria-pressed',String(value===days))
  b.onclick=()=>showAnalytics(root,listings,open,value)
 }
 const known=(!s.markets.length&&listings.every(r=>r.item))||s.markets.some(m=>m.trades)
 const buys=s.swaps.filter(t=>t.buy).length
 tiles(root,[
  ['Swap volume',known?amount(s.volume)+' XLM':'Unavailable',known?countLabel(buys,'buy')+' / '+countLabel(s.swaps.length-buys,'sell'):'Awaiting history'],
  ['Trading wallets',known?String(s.traders):'—','Distinct swap addresses'],
  ['Pool reserves',amount(s.liquidity)+' XLM',countLabel(s.markets.length,'trading pool')],
  ['Factory launches',String(listings.length),countLabel(s.creators,'creator')+' / '+s.closed+' cancelled']
 ])
 let filterSwaps
 const panel=add(root,'section','','volumePanel')
 const caption=add(panel,'div','','metricHeader')
 add(caption,'b',s.step===1?'Daily volume':'Volume per '+s.step+' days')
 add(caption,'small','Test XLM / UTC')
 if(!s.swaps.length)add(panel,'p',known?'No indexed swaps in this period.':'Trade history unavailable.')
 else{
  const peak=s.bins.reduce((max,b)=>b.xlm>max?b.xlm:max,0n)
  const chart=add(panel,'div','','volumeBars')
  const readout=add(panel,'div','','metricHeader')
  const current=add(readout,'span')
  const total=add(readout,'b')
  for(const bin of s.bins){
   const button=add(chart,'button')
   const bar=add(button,'span')
   bar.style.height=Number(bin.xlm*10000n/peak)/100+'%'
   const range=date(bin.date)+(s.step===1?'':' to '+date(Math.min(Date.now(),bin.date+(s.step-1)*86400000)))
   const detail=amount(bin.xlm)+' XLM / '+countLabel(bin.count,'swap')
   button.title=range+' / '+detail
   button.setAttribute('aria-label',button.title)
   button.onfocus=button.onmouseenter=()=>{current.textContent=range;total.textContent=detail}
   button.setAttribute('aria-pressed','false')
   button.onclick=()=>filterSwaps(button,bin,range)
   if(bin.xlm)button.onfocus()
  }
 }
 add(root,'h3','Markets by volume')
 pairs(root,s.markets,open,true,s.swaps)
 if(s.swaps.length){
  const heading=add(root,'div','','metricHeader')
  const title=add(heading,'h3','Recent swaps')
  const reset=add(heading,'button','Show all dates')
  const feed=add(root,'div','','platformFeed')
  let selected
  function display(rows,offset=0){
   if(!offset)feed.replaceChildren()
   if(!rows.length)add(feed,'p','No indexed swaps for these dates.')
   for(const t of rows.slice(offset,offset+12)){
    const link=add(feed,'a')
    link.href='https://stellar.expert/explorer/testnet/tx/'+t.hash
    link.target='_blank';link.rel='noopener noreferrer'
    add(link,'b',t.buy?'Buy':'Sell',t.buy?'positive':'negative')
    add(link,'span',t.ticker)
    add(link,'span',amount(t.xlm)+' XLM')
    add(link,'small',date(t.time*1000)+' / '+new Date(t.time*1000).toISOString().slice(11,19)+' UTC \u2197')
    }
   if(rows.length>offset+12){
    const more=add(feed,'button','Show more swaps')
    more.onclick=()=>{more.remove();display(rows,offset+12)}
   }
  }
  filterSwaps=(button,bin,range)=>{
   selected?.setAttribute('aria-pressed','false')
   selected=selected===button?undefined:button
   selected?.setAttribute('aria-pressed','true')
   reset.hidden=!selected
   title.textContent=selected?'Swaps / '+range:'Recent swaps'
   display(selected?s.swaps.filter(t=>t.time*1000>=bin.date&&t.time*1000<bin.date+s.step*86400000):s.swaps)
  }
  reset.onclick=()=>filterSwaps()
  filterSwaps()
 }
 const coverage=add(root,'details','','coverage')
 add(coverage,'summary','Data coverage')
 add(coverage,'p','Volume counts indexed swaps only. Launches, creator counts and reserves reflect current factory data. Dates use UTC.')
 for(const m of s.markets)add(coverage,'p',m.item.ticker+' #'+(m.index+1)+' / '+(m.start?'Ledgers '+m.start+' to '+m.sequence:'History unavailable')+(m.gap?' / Coverage gap':'')+(m.cached?' / Saved snapshot':''))
}
