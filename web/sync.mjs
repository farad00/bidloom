import batches from './trade-receipts.json' with {type:'json'}
import snapshot from './swap-index.json' with {type:'json'}
import {advance,mergeTrades,savedSwaps,unpack,serialize} from './history.mjs'

const active=new Map()
const storageKey=(id,asset)=>'veil.trades.testnet.v1.'+id+'.'+asset
export function initialHistory(id,asset){
 if(active.has(id+asset))return active.get(id+asset)
 const base=unpack(snapshot.sales[id],id,asset)
 if(base&&id==='CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5'){
  const trades=unpack({id,asset,trades:batches.map(t=>t.swap)},id,asset).trades
  base.trades=mergeTrades(trades,base.trades)
 }
 try{
  const local=unpack(JSON.parse(localStorage.getItem(storageKey(id,asset))),id,asset)
  if(local&&Number.isSafeInteger(local.through)&&Number.isSafeInteger(local.start)&&local.start>0&&local.through>=local.start&&
     (!base||local.through>base.through&&local.start<=base.start)&&
     local.trades.every(t=>/^[a-f0-9]{64}$/.test(t.hash)&&typeof t.trader==='string'&&Number.isSafeInteger(t.ledger)&&t.ledger<=local.through&&Number.isSafeInteger(t.time)&&typeof t.buy==='boolean'&&t.x>0n&&t.y>0n&&t.xlm>0n&&t.tokens>0n)){
   if(base)local.trades=mergeTrades(base.trades,local.trades)
   active.set(id+asset,local)
   return local
  }
 }catch{}
 return base
}
function remember(next){
 active.set(next.id+next.asset,next)
 try{localStorage.setItem(storageKey(next.id,next.asset),serialize(next))}catch{}
}
export async function recentSwaps(server,id,asset){
 const {latestLedger,oldestLedger}=await server.getHealth()
 const tip=latestLedger-1
 let index=initialHistory(id,asset)
 if(index&&tip<index.through){
  index=unpack(snapshot.sales[id],id,asset)
  if(index&&index.through>tip)throw Error('RPC behind indexed history')
 }
 const first=Math.max(oldestLedger,tip-3999)
 if(!index||index.through+1<oldestLedger){
  index={id,asset,start:first,through:first-1,trades:index?.trades??[],gap:!!index}
 }
 const updated=await advance(server,index,tip,remember)
 const trades=mergeTrades(updated.trades,savedSwaps(id,asset))
 return {trades,latest:updated.trades[0],sequence:updated.through,start:updated.start,gap:updated.gap,checked:Date.now()}
}
