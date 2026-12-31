import test from 'node:test'
import assert from 'node:assert/strict'
import {recoveryForm} from '../web/private-round.mjs'

test('brief tab switches mask the allocation without restarting its deadline',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
 globalThis.document=Object.assign(new EventTarget(),{getElementById:()=>panel})
 globalThis.window=new EventTarget()
 globalThis.MutationObserver=class{observe(){}}
 t.after(()=>{delete globalThis.document;delete globalThis.window;delete globalThis.MutationObserver})
 const panel={children:[]},nodes=[]
 function child(parent,tag,textContent,className){
  const node=Object.assign(new EventTarget(),{tag,textContent,className,children:[],files:[],style:{},
   parentElement:parent,isConnected:true,setAttribute(){},replaceChildren(){this.children=[]}})
  parent.children.push(node)
  nodes.push(node)
  return node
 }
 const visibility=hidden=>{
  document.hidden=hidden
  document.dispatchEvent(new Event('visibilitychange'))
 }
 const recover=async()=>({balance:{tokens:10n,withdrawn:0n,available:10n}})
 recoveryForm(panel,child,{},0,{},recover,{sale:'sale',bidders:['account']})
 const result=nodes.find(n=>n.className==='privateResult')
 const submit=nodes.find(n=>n.textContent==='Check allocation')
 const check=()=>{
  nodes.find(n=>n.type==='file').files=[new Blob(['fixture'])]
  nodes.find(n=>n.type==='password').value='fixture'
  return submit.onclick()
 }
 await check()
 assert.equal(result.children.length,3)
 visibility(true)
 assert.equal(result.style.display,'none')
 t.mock.timers.tick(10000)
 visibility(false)
 assert.equal(result.style.display,'')
 assert.equal(result.children.length,3)
 t.mock.timers.tick(50000)
 assert.equal(result.children.length,0)
 assert.equal(submit.hidden,false)
 const pending=check()
 visibility(true)
 await pending
 assert.equal(result.style.display,'none')
 t.mock.timers.setTime(Date.now()+61000)
 visibility(false)
 assert.equal(result.children.length,0)
 await check()
 nodes.find(n=>n.textContent==='Clear').onclick()
 assert.equal(result.children.length,0)
 await check()
 window.dispatchEvent(new Event('pagehide'))
 assert.equal(result.children.length,0)
})
