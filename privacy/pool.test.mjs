import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import index from '../web/swap-index.json' with {type:'json'}
import {quote} from '../web/math.mjs'
const build=createRequire(import.meta.url)('./target/zk/pool_js/witness_calculator.js')
const code=readFileSync(new URL('./target/zk/pool_js/pool.wasm',import.meta.url))
const trades=index.sales.CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5.trades
async function check(input){
 const calc=await build(code)
 return (await calc.calculateWitness(input,true)).slice(1,18)
}
// Test vectors split an archived aggregate. These were ordinary public swaps.
function vector(t){
 const [n,out,a,b]=(t.buy?[t.xlm,t.tokens,t.x,t.y]:[t.tokens,t.xlm,t.y,t.x]).map(BigInt)
 const x=a-n,y=b+out
 assert.equal(quote(x,y,n),out)
 const q=n/4n
 const size=[q-1n,q,q,n-3n*q+1n]
 let sum=0n
 const minimum=size.map(v=>{
  const prev=sum*out/n
  sum+=v
  return sum*out/n-prev
 })
 assert.equal(minimum.reduce((a,b)=>a+b),out)
 return {input:{size,minimum,x,y,deposit:n,scope:[1,2,3,4],nonce:[5,6,7,8]},out,n}
}
test('four-order circuit matches archived buy and sell totals with exact rounding',async()=>{
 for(const side of [true,false]){
  const {input,out,n}=vector(trades.find(t=>t.buy===side))
  const w=await check(input)
  assert.deepEqual(w.slice(8),[n,out,1n,2n,3n,4n,n,input.x,input.y])
  const shifted=await check({...input,scope:[9,2,3,4]})
  assert.notEqual(shifted[0],w[0])
  assert.notEqual(shifted[4],w[4])
  for(let i=0;i<4;i++){
   const minimum=input.minimum.slice()
   minimum[i]++
   await assert.rejects(check({...input,minimum}))
  }
 }
})
test('four-order circuit enforces deposit, limits, nonce and reserve bounds',async()=>{
 const {input}=vector(trades.find(t=>t.buy))
 for(const patch of [{deposit:1n},{minimum:[0,1,1,1]},{size:[0,2,3,4]},{nonce:[1n<<248n,2,3,4]},{x:10n**16n},{y:0n}]){
  await assert.rejects(check({...input,...patch}))
 }
})
import {poolScopes,checkPoolSignals} from '../web/pool-batch.mjs'
import {Keypair} from '@stellar/stellar-sdk'
test('batch binds participants, pool, direction, deadline and ordered commitments',async()=>{
 const pool='CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5'
 const accounts=Array.from({length:4},()=>Keypair.random().publicKey())
 for(const buy of [true,false]){
  const terms={executor:index.factory,pool,asset:index.sales[pool].asset,accounts,buy,deadline:100n,round:1n}
  const {input}=vector(trades.find(t=>t.buy===buy))
  const signals=await check({...input,scope:await poolScopes(terms)})
  const state={orders:signals.slice(0,4),deposit:input.deposit,now:99n,x:buy?input.x:input.y,y:buy?input.y:input.x}
  const result=await checkPoolSignals(terms,state,signals)
  assert.equal(result.output,signals[9])
  for(const change of [{buy:!buy},{deadline:101n},{round:2n},{accounts:[...accounts].reverse()}])
   await assert.rejects(checkPoolSignals({...terms,...change},state,signals))
  for(const change of [{now:101n},{x:state.x+1n},{orders:[...state.orders].reverse()}])
   await assert.rejects(checkPoolSignals(terms,{...state,...change},signals))
 }
})
