import test from 'node:test'
import assert from 'node:assert/strict'
import {swapHome,snapshot} from '../web/swap-home.mjs'
import verified from '../web/verified.json' with {type:'json'}
import {tradeQuote} from '../web/math.mjs'
import {amount} from '../web/portfolio.mjs'
const el=()=>({children:[],setAttribute(k,v){this[k]=v},append(b){this.children.push(b)},replaceChildren(){this.children=[]},click(){this.onclick()},focus(){}})
globalThis.document={createElement:el}
function desk(fetchPool){
 const ids={},calls=[]
 const root={set innerHTML(html){
  for(const m of html.matchAll(/id="(\w+)"([^>]*)>/g))ids[m[1]]={...el(),hidden:m[2].includes('hidden')}
  ids.fromValue.value='1';ids.tolerance.value='50'
 },querySelector:s=>ids[s.slice(1)]}
 swapHome(root,{fetchPool,review:q=>calls.push(q),showMarkets(){}})
 return {ids,calls}
}
test('recorded pool fallback cannot start a swap and shows the historical chart',async()=>{
 const {ids,calls}=desk(async()=>{throw Error()})
 await Promise.resolve()
 assert.match(ids.reserveState.textContent,/Offline estimate/)
 assert.equal(ids.toValue.textContent,amount(tradeQuote(snapshot().market,true,'1',50).output))
 ids.reviewSwap.click()
 assert.equal(ids.historyPanel.hidden,false)
 assert.equal(calls.length,0)
})
test('verified pool transfers direction, size and slippage only after review',async()=>{
 const {ids,calls}=desk(async()=>({...snapshot().market,asset:verified.asset}))
 await Promise.resolve()
 ids.reverse.click()
 ids.sizes.children[1].click()
 ids.tolerance.value='10'
 ids.tolerance.onchange()
 assert.equal(calls.length,0)
 ids.reviewSwap.click()
 assert.deepEqual(calls,[{id:verified.id,value:'10000',buy:false,limit:'10'}])
 ids.fromValue.value='-5'
 ids.fromValue.oninput()
 assert.equal(ids.reviewSwap.disabled,true)
 ids.reviewSwap.click()
 assert.equal(calls.length,1)
})
test('different Testnet asset cannot use review action',async()=>{
 const {ids}=desk(async()=>({...snapshot().market,asset:'wrong'}))
 await Promise.resolve()
 assert.match(ids.reserveState.textContent,/Offline estimate/)
})
