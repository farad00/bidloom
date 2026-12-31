import {test} from 'node:test'
import assert from 'node:assert/strict'
import {unit,parseAmount,format,quote,allocation,commitment} from '../web/math.mjs'
test('all combinations of three positive bids conserve stroops',()=>{
 for(let a=1n;a<=100n;a++)for(let b=1n;b<=100n;b++)for(let c=1n;c<=100n;c++){
 const total=a+b+c
 assert.equal(allocation(0n,a,total)+allocation(a,b,total)+allocation(a+b,c,total),(total>100n?100n:total)*unit)
 }
})
test('fee preserves pool invariant in both directions',()=>{
 let x=180n*unit,y=920000000n*unit
 for(let i=1n;i<=3000n;i++){
 const n=i*12345n,v=quote(x,y,n)
 assert((x+n)*(y-v)>=x*y)
 ;[x,y]=[y-v,x+n]
 }
})
test('exact amount handling',()=>{
 for(let s of ['','0','3.00000001','-2','Infinity','1e3'])assert.throws(()=>parseAmount(s))
 assert.equal(format(parseAmount('40.0000001')),'40.0000001')
})
test('hash binds sale, bidder, lots and secret',async()=>{
 let base=[[1],[2],80,new Uint8Array(32)]
 const h=await commitment(...base)
 for(let i=0;i<4;i++){
 let v=base.slice()
 v[i]=[[3],[3],81,new Uint8Array(32).fill(3)][i]
 assert.notDeepEqual(h,await commitment(...v))
 }
 assert.deepEqual(h,await commitment(...base))
})
import {position,amount,remaining} from '../web/portfolio.mjs'
test('portfolio tracks reveal windows, allocations and refunds in stroops',()=>{
 const s={state:0,creator:'B',close:100n,end:200n,expiry:300n,lots:160n}
 const b={lots:0,prefix:0n,claimed:false}
 assert.equal(position(s,null,0n,'A',45),null)
 assert.equal(position(s,b,0n,'A',99).locked,100n*unit)
 assert.equal(position(s,b,0n,'A',100).action,'Reveal bid')
 assert.equal(position(s,b,0n,'A',200).action,'Awaiting funding')
 assert.equal(position(s,b,0n,'A',300).action,'Cancel sale')
 s.state=1
 assert.equal(position(s,b,0n,'A').refund,100n*unit)
 b.lots=80
 const result=position(s,b,0n,'A')
 assert.equal(result.refund,50n*unit)
 assert.equal(amount(result.tokens),'50,000,000')
 assert.equal(amount(1n),'0.0000001')
 assert.equal(remaining(101n,40),'1m 1s left')
 s.state=2
 assert.equal(position(s,b,0n,'A').refund,100n*unit)
 b.claimed=true
 assert.equal(position(s,b,0n,'A').refund,0n)
})
import {tradeQuote} from '../web/math.mjs'
test('trade quotes match both pool directions and protect the minimum',()=>{
 const pool={state:1,x:200n*unit,y:900000000n*unit}
 for(const buy of [true,false]){
  const value=buy?'1':'1000000'
  const q=tradeQuote(pool,buy,value)
  assert.equal(q.output,quote(buy?pool.x:pool.y,buy?pool.y:pool.x,parseAmount(value)))
  assert.equal(q.minimum,q.output*995n/1000n)
 }
 assert.throws(()=>tradeQuote(pool,true,'10',10000))
 assert.throws(()=>tradeQuote(pool,false,'0.0000001'))
 assert.throws(()=>tradeQuote(pool,false,'100000001'))
})
import {saveBid,openBid} from '../web/backup.mjs'
test('password-protected bid backup round trip, legacy and wrong credentials',async()=>{
 const record={who:'wallet',id:'sale',n:43,salt:'ad'.repeat(32)}
 const password='example for testing only'
 const encrypted=await saveBid(record,password)
 assert.ok(!encrypted.includes(record.salt))
 assert.ok(!encrypted.includes(password))
 assert.deepEqual(await openBid(encrypted,password,'sale','wallet'),record)
 assert.deepEqual(await openBid(JSON.stringify(record),'','sale','wallet'),record)
 await assert.rejects(openBid(encrypted,'incorrect','sale','wallet'),/Incorrect/)
 await assert.rejects(openBid(encrypted,password,'other','wallet'),/match/)
 await assert.rejects(saveBid(record,'short'),/12/)
})
import {statistics} from '../web/analytics.mjs'
import verified from '../web/verified.json' with {type:'json'}
const recorded=verified.trades.map(t=>({...t,xlm:BigInt(t.xlm)}))
const pools=[{item:{ticker:'VORB',creator:'creator'},index:1,data:{state:1,x:2017763631n},trades:recorded},{item:{ticker:'VORB',creator:'creator'},index:0,data:{state:2}}]
test('analytics reconciles archived trades and excludes cancelled pools',()=>{
 const report=statistics(pools,0,recorded.at(-1).time*1000)
 assert.equal(report.volume,22236369n)
 assert.equal(report.liquidity,2017763631n)
 assert.equal(report.swaps.length,3)
 assert.equal(report.traders,2)
 assert.equal(report.creators,1)
 assert.equal(report.closed,1)
 assert.equal(report.bins.reduce((n,d)=>n+d.xlm,0n),report.volume)
})
test('UTC filters and duplicate receipts preserve pool totals',()=>{
 const now=(recorded.at(-1).time+8*86400)*1000
 const report=statistics([...pools,{index:2}],7,now)
 assert.equal(report.bins.length,7)
 assert.equal(report.volume,0n)
 assert.equal(report.liquidity,2017763631n)
 assert.equal(report.missing,1)
 assert.equal(statistics([{...pools[0],trades:recorded.concat(recorded)}],30,now).volume,22236369n)
})
import {candles} from '../web/candles.mjs'
const swaps=recorded.map(t=>({...t,x:BigInt(t.x),y:BigInt(t.y),tokens:BigInt(t.tokens)})).reverse()
test('minute candles reconstruct VORB reserve changes and leave idle minutes empty',()=>{
 const bars=candles(swaps,60)
 assert.equal(bars.length,2)
 assert.deepEqual(bars[0],{time:1797550920,open:2222222n,high:2244472n,low:2222222n,close:2239474n,count:2,volume:12236369n})
 assert.equal(bars[1].time-bars[0].time,660)
 assert.equal(bars[1].open,bars[0].close)
 assert.equal(bars[1].close,2261809n)
})
test('VORB hourly candle deduplicates real receipts and reconciles total XLM',()=>{
 const bars=candles([...swaps,...swaps],3600)
 assert.equal(bars.length,1)
 assert.equal(bars[0].volume,22236369n)
 assert.equal(bars[0].count,3)
 assert.equal(bars[0].high,2261809n)
 assert.deepEqual(candles([],60),[])
 assert.throws(()=>candles(swaps,0),RangeError)
})
test('sell candle opens at the preceding buy and closes lower',()=>{
 const bars=candles(swaps,30)
 assert.equal(bars.length,3)
 assert.equal(bars[1].open,2244472n)
 assert.equal(bars[1].close,2239474n)
 assert.equal(bars[1].volume,2236369n)
})
import {tradeDetails} from '../web/math.mjs'
test('average prices and impact reconcile with executed buys and sells',()=>{
 for(const trade of swaps){
  const {x,y,buy,xlm,tokens}=trade
  const before={x:buy?x-xlm:x+xlm,y:buy?y+tokens:y-tokens}
  const {price,impact}=tradeDetails(before,buy,{n:buy?xlm:tokens,output:buy?tokens:xlm})
  assert.equal(price,xlm*1000000n*unit/tokens)
  assert.ok(impact>=0n&&impact<100n)
  assert.equal(impact,buy?49n:11n)
 }
})
