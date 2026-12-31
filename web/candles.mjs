import {unit} from './math.mjs'

// The history feed is newest first. Use both sides of each confirmed swap
// so a single swap has a real opening and closing reserve ratio.
export function candles(rows,seconds){
 if(!Number.isSafeInteger(seconds)||seconds<1)throw RangeError('Invalid interval')
 const bars=[]
 const seen=new Set()
 for(const t of rows.slice().reverse().sort((a,b)=>a.time-b.time||a.ledger-b.ledger)){
  if(seen.has(t.hash))continue
  seen.add(t.hash)
  const time=Math.floor(t.time/seconds)*seconds
  const beforeX=t.buy?t.x-t.xlm:t.x+t.xlm
  const beforeY=t.buy?t.y+t.tokens:t.y-t.tokens
  const open=beforeX*1000000n*unit/beforeY
  const close=t.x*1000000n*unit/t.y
  if(bars.at(-1)?.time!==time)bars.push({time,open,high:open,low:open,close,volume:0n,count:0})
  const bar=bars.at(-1)
  for(const p of [open,close]){
   if(p>bar.high)bar.high=p
   if(p<bar.low)bar.low=p
  }
  bar.close=close
  bar.volume+=t.xlm
  bar.count++
 }
 return bars
}
