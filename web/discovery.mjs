export function selectMarkets(items,query,phase,sort,saved){
 const q=query.trim().toLowerCase().replace(/^\$/,'')
 const score=r=>sort==='bids'?BigInt(r.data.bids):sort==='liquidity'?r.data.x:sort==='valuation'?(r.data.state===1?r.data.x*10000000000000000n/r.data.y:0n):BigInt(r.index)
 return items.filter(({item,status})=>{
  if(!item)return !q&&phase==='All'
  if(phase==='Saved'?!saved.has(item.sale):phase!=='All'&&phase!==status)return false
  return [item.name,item.ticker,item.sale,item.asset,item.creator].some(v=>String(v).toLowerCase().includes(q))
 }).sort((a,b)=>{
  if(!a.item||!b.item)return Number(!!b.item)-Number(!!a.item)
  const x=score(a),y=score(b)
  return x===y?b.index-a.index:x>y?-1:1
 })
}
export function savedMarkets(storage,key){
 try{
  const ids=JSON.parse(storage.getItem(key)||'[]')
  return new Set(ids.filter(x=>/^C[A-Z2-7]{55}$/.test(x)))
 }catch{return new Set()}
}
