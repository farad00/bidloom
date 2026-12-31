import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pairModels,filterPairs} from '../web/pairs.mjs'
import {archivedOrbit,marketArt,artwork} from '../web/launch-board.mjs'
import {proofPage} from '../web/proof.mjs'
test('Pairs rejects non-trading and empty pools and supports asset search',()=>{
 const row=archivedOrbit()
 const rows=pairModels([{},row,{...row,data:{...row.data,state:0}},{...row,data:{...row.data,y:0n}}])
 assert.equal(rows.length,1)
 assert.ok(rows[0].history.length>=5)
 assert.equal(filterPairs(rows,'$vorb','pool').length,1)
 assert.equal(filterPairs(rows,row.item.asset,'recent').length,1)
 assert.equal(filterPairs(rows,'foobar','pool').length,0)
})
test('test launch designs are distinct',()=>{
 const covers=['GLCR','FINCH','TARC','NSIG'].map(ticker=>artwork(marketArt({ticker},1)))
 assert.equal(new Set(covers).size,4)
})
test('privacy verification and receipt links still work without RPC',async()=>{
 const nodes=[]
 function child(parent,tag,textContent,className){
  const node={tag,textContent,className,setAttribute(){},classList:{add(){}}}
  nodes.push(node)
  return node
 }
 await proofPage(child(null,'main'),child,{},()=>{})
 assert.equal(nodes.filter(n=>n.className==='visibilityCard').length,3)
 assert.equal(nodes.filter(n=>n.className==='proofReceipts').length,2)
 const buttons=nodes.filter(n=>n.tag==='button')
 assert.equal(buttons.length,2)
 for(const b of buttons)await b.onclick()
 assert.equal(nodes.filter(n=>n.className==='matched').length,2)
 assert.ok(nodes.filter(n=>n.href?.startsWith('https://stellar.expert/explorer/testnet/tx/')).length>=12)
})
