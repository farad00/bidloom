import {mergeTrades,savedSwaps} from './history.mjs'
import {artwork,marketArt} from './launch-board.mjs'
import {initialHistory} from './sync.mjs'
import {amount} from './portfolio.mjs'
import {unit} from './math.mjs'

export function pairModels(entries){
 return entries.filter(r=>r.item&&r.data?.state===1&&r.data.y>0n).map(row=>{
  const {item,index,data}=row
  const history=mergeTrades(initialHistory(item.sale,item.asset)?.trades||[],savedSwaps(item.sale,item.asset))
  return {...row,history,price:data.x*1000000n*unit/data.y,fdv:data.x*1000000000n*unit/data.y,
   art:marketArt(item,index)}
 })
}
export function filterPairs(rows,query,sort){
 const term=query.trim().toLowerCase().replace(/^\$/,'')
 return rows.filter(({item})=>[item.name,item.ticker,item.sale,item.asset,item.ticker+'/XLM'].some(v=>v.toLowerCase().includes(term)))
 .sort((a,b)=>sort==='recent'?b.index-a.index:a.data.x===b.data.x?b.index-a.index:a.data.x>b.data.x?-1:1)
}
function add(parent,tag,cls,text){
 const node=document.createElement(tag)
 node.className=cls||''
 if(text!=null)node.textContent=text
 parent.append(node)
 return node
}

export function swapStats(history){
 const swaps=history.slice(0,20).reverse()
 if(!swaps.length)return null
 const t=swaps[0]
 const ratio=(x,y)=>Number(x)/Number(y)
 const start=ratio(t.buy?t.x-t.xlm:t.x+t.xlm,t.buy?t.y+t.tokens:t.y-t.tokens)
 const points=[start,...swaps.map(v=>ratio(v.x,v.y))]
 return {points,change:(points.at(-1)/start-1)*100,volume:swaps.reduce((sum,v)=>sum+v.xlm,0n)}
}
function trend(cell,points){
 const min=Math.min(...points),span=Math.max(...points)-min
 const coords=points.map((p,i)=>[3+i*114/(points.length-1),span?32-28*(p-min)/span:18])
 const path=coords.map(p=>p.join(',')).join(' ')
 const [x,y]=coords.at(-1)
 cell.innerHTML='<svg aria-hidden="true" viewBox="0 0 120 38"><polygon fill="currentColor" opacity=".09" points="3,38 '+path+' 117,38"/><polyline points="'+path+'" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="'+x+'" cy="'+y+'" r="3" fill="currentColor"/></svg>'
}
export function showPairs(root,entries,open,readOnly=false,load=null){
 const query=root.querySelector('.pairQuery')?.value||''
 const order=root.querySelector('.pairSort')?.value||'pool'
 const active=root.querySelector('.pairQuery')===document.activeElement
 root.replaceChildren()
 const rows=pairModels(entries)
 const stage=add(root,'section','pairStage')
 const bar=add(stage,'div','pairBar')
 const token=add(bar,'div','payment')
 add(token,'span','xlmMark','✦')
 const identification=add(token,'div','')
 add(identification,'b','','XLM markets')
 add(identification,'small','','Stellar Testnet · 0.25% pool fee')
 const search=add(bar,'input','pairQuery')
 search.type='search';search.placeholder='Search token or contract';search.value=query
 search.setAttribute('aria-label','Search pairs')
 const sort=add(bar,'select','pairSort')
 sort.setAttribute('aria-label','Sort pairs')
 for(const [label,value] of [['Most XLM','pool'],['Newest','recent']])add(sort,'option','',label).value=value
 sort.value=order
 const grid=add(stage,'div','marketList')
 const requests=new Map()
 const peak=rows.reduce((n,r)=>r.data.x>n?r.data.x:n,1n)
 function draw(){
  grid.replaceChildren()
  const filtered=filterPairs(rows,search.value,sort.value)
  if(!filtered.length){
   const msg=add(grid,'div','empty')
   add(msg,'strong','',rows.length?'No matching pairs':'No active pools found')
   if(rows.length)add(msg,'button','','Clear search').onclick=()=>{search.value='';draw();search.focus()}
   return
  }
  const table=add(grid,'table','pairTable')
  table.setAttribute('aria-label','XLM markets. Change, volume and trend use up to 20 indexed swaps.')
  const labels=['Pair','Price / 1M','Change','XLM reserve','Volume','Trend','Action']
  const header=add(add(table,'thead'),'tr')
  for(const label of labels)add(header,'th','',label).scope='col'
  const body=add(table,'tbody')
  for(const row of filtered){
   const {item,data,index,recorded,art,price}=row
   const tr=add(body,'tr')
   const cell=cls=>{
    const c=add(tr,'td',cls)
    c.dataset.label=labels[c.cellIndex]
    return c
   }
   const head=add(add(tr,'th'),'div','marketTop')
   head.parentNode.scope='row'
   add(head,'span','pairImage').style.backgroundImage=artwork(art)
   const name=add(head,'div','pairName')
   add(name,'b','',item.ticker)
   add(name,'span','',' / XLM')
   const link=add(name,'a','',item.name+' ↗')
   link.href='https://stellar.expert/explorer/testnet/contract/'+item.sale
   link.target='_blank';link.rel='noopener noreferrer';link.title='View contract on Stellar Expert'
   if(recorded)add(name,'small','','Recorded')
   const value=cell('quote')
   add(value,'span','',amount(price))
   add(value,'small','',' XLM')
   value.title='Fully diluted value · '+amount(row.fdv)+' XLM'
   const change=cell('delta')
   const reserve=cell('reserve')
   add(reserve,'span','',amount(data.x))
   add(reserve,'i','').style.setProperty('--filled',Number(data.x*10000n/peak)/100+'%')
   const volume=cell('turnover')
   const graph=cell('spark')
   const action=add(cell('go'),'button','marketAction',recorded||readOnly?'View →':'Trade →')
   action.setAttribute('aria-label',(recorded||readOnly?'View ':'Trade ')+item.ticker)
   action.onclick=()=>open(index)
   function update(history,note){
    const stats=swapStats(history)
    graph.replaceChildren()
    change.replaceChildren()
    volume.replaceChildren()
    if(!stats){
     change.textContent=volume.textContent='—'
     add(graph,'small','',note||'No indexed swaps')
     return
    }
    const {points,change:pct,volume:total}=stats
    const tone=pct<0?'down':pct>0?'up':'flat'
    add(change,'span',tone,(pct>0?'+':'')+pct.toFixed(2)+'%')
    add(volume,'span','',amount(total))
    add(volume,'small','',' XLM')
    graph.className='spark '+tone
    trend(graph,points)
    const count=points.length-1
    add(graph,'small','',count+(count===1?' swap':' swaps')+(note?' · '+note:''))
   }
   update(row.history,load?'Checking':'Saved')
   if(load){
    if(!requests.has(item.sale))requests.set(item.sale,load(item))
    requests.get(item.sale).then(result=>{
     if(tr.isConnected)update(result.trades,result.gap?'Partial':'')
    }).catch(()=>{if(tr.isConnected)update(row.history,row.history.length?'Saved':'Unavailable')})
   }
  }
  add(grid,'small','pairNote','Change, volume and trend cover up to 20 indexed swaps per pair.')
 }
 search.oninput=sort.onchange=draw
 draw()
 if(active)search.focus()
}
