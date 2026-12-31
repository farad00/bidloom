import {test} from 'node:test'
import assert from 'node:assert/strict'
import {recordedRounds,archivedOrbit,ribbon,roundCard,artwork} from '../web/launch-board.mjs'
import {snapshot} from '../web/swap-home.mjs'
import {readFileSync} from 'node:fs'
function child(parent,tag,text,cls){
 const el={tag,text,cls,children:[],style:{}}
 parent.children.push(el)
 return el
}
test('recorded market uses indexed reserves and tape opens the actual receipts',()=>{
 const root={children:[]}
 ribbon(root,child);ribbon(root,child)
 const {trades,last}=snapshot()
 assert.equal(root.children.length,trades.length)
 assert.ok(root.children[0].href.endsWith(last.hash))
 assert.equal(archivedOrbit().data.x,BigInt(last.x))
 assert.equal(archivedOrbit().recorded,true)
})
test('archive cards have distinct contracts, artwork and working actions',()=>{
 const rows={children:[]},opened=[]
 for(const row of recordedRounds){
  roundCard(rows,child,row,r=>opened.push(r.sale))
  rows.children.at(-1).children[0].onclick()
  assert.ok(artwork(row.art).startsWith('url("data:image/svg+xml,'))
 }
 assert.equal(new Set(opened).size,3)
 assert.ok(!opened.includes(archivedOrbit().item.sale))
})
test('Explore is the default and the header keeps Swap reachable',()=>{
 const doc=readFileSync('web/index.html','utf8')
 assert.match(doc,/id=discover>Explore.*id=pairs>Pairs.*id=swap>Swap/)
 assert.match(doc,/id="tape"/)
 assert.match(readFileSync('web/network.js','utf8'),/if\(!page\|\|page==='launches'\)return run\(browse\)/)
})
