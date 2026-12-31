import {test} from 'node:test'
import assert from 'node:assert/strict'
import {walletPicker} from '../web/wallet.mjs'

function setup(location){
 const nodes={}
 const doc={location,getElementById:id=>nodes[id]??={dataset:{},showModal(){this.open=true},close(){this.open=false}}}
 const api={isConnected:async()=>({isConnected:false}),requestAccess:async()=>({address:'selected'}),network:async()=>{}}
 return {open:walletPicker(doc,api),nodes,api}
}
test('open immediately, refresh detection and request only after selection',async()=>{
 const {open,nodes,api}=setup()
 let requests=0
 api.requestAccess=async()=>{requests++;return {address:'selected'}}
 const result=open()
 assert.equal(nodes.walletDialog.open,true)
 await Promise.resolve()
 assert.equal(nodes.walletDialog.dataset.state,'missing')
 api.isConnected=async()=>({isConnected:true})
 await nodes.scanWallets.onclick()
 assert.equal(nodes.walletDialog.dataset.state,'ready')
 assert.equal(requests,0)
 await nodes.pickVarial.onclick()
 assert.equal(await result,'selected')
 assert.equal(nodes.walletDialog.open,false)
})
test('closing a pending request ignores late approval even after reopening',async()=>{
 const {open,nodes,api}=setup()
 let approve
 api.requestAccess=()=>new Promise(resolve=>{approve=resolve})
 api.isConnected=async()=>({isConnected:true})
 const first=open()
 await Promise.resolve()
 const click=nodes.pickVarial.onclick()
 nodes.walletClose.onclick()
 assert.equal(await first,null)
 const second=open()
 approve({address:'old'})
 await click
 assert.equal(nodes.walletDialog.open,true)
 nodes.walletDialog.oncancel({preventDefault(){}})
 assert.equal(await second,null)
})
test('wrong network stays in the dialog and allows retry',async()=>{
 const {open,nodes,api}=setup()
 api.network=async()=>{throw Error('Choose Testnet')}
 api.isConnected=async()=>({isConnected:true})
 const result=open()
 await Promise.resolve()
 await nodes.pickVarial.onclick()
 assert.equal(nodes.walletStatus.textContent,'Choose Testnet')
 assert.equal(nodes.pickVarial.disabled,false)
 api.network=async()=>{}
 await nodes.pickVarial.onclick()
 assert.equal(await result,'selected')
})
test('unavailable Varial cannot start an access request and localhost preserves launch',async()=>{
 const {open,nodes,api}=setup(new URL('http://127.0.0.1:4193/#launch/3'))
 let calls=0
 api.requestAccess=async()=>{calls++}
 const result=open()
 assert.equal(nodes.pickVarial.disabled,true)
 await Promise.resolve()
 assert.equal(nodes.pickVarial.disabled,true)
 await nodes.pickVarial.onclick()
 assert.equal(calls,0)
 assert.equal(nodes.localhostFix.href,'http://localhost:4193/#launch/3')
 nodes.walletClose.onclick()
 assert.equal(await result,null)
})

test('returning wallet reuses access only after selection and validates Testnet',async()=>{
 const {open,nodes,api}=setup()
 let reads=0,requests=0,checks=0
 api.isConnected=async()=>({isConnected:true})
 api.getAddress=async()=>{reads++;return {address:'authorized'}}
 api.requestAccess=async()=>{requests++}
 api.network=async()=>{checks++}
 const result=open()
 await Promise.resolve()
 assert.equal(reads,0)
 await nodes.pickVarial.onclick()
 assert.equal(await result,'authorized')
 assert.deepEqual([reads,requests,checks],[1,0,1])
})
test('empty approval response can recover a newly authorized address',async()=>{
 const {open,nodes,api}=setup()
 let allowed=false
 api.isConnected=async()=>({isConnected:true})
 api.getAddress=async()=>({address:allowed?'authorized':''})
 api.requestAccess=async()=>{allowed=true;return {address:''}}
 const result=open()
 await Promise.resolve()
 await nodes.pickVarial.onclick()
 assert.equal(await result,'authorized')
})
test('an explicit rejection never falls back to a different account',async()=>{
 const {open,nodes,api}=setup()
 let reads=0
 api.isConnected=async()=>({isConnected:true})
 api.getAddress=async()=>({address:reads++?'other':''})
 api.requestAccess=async()=>({error:{code:4001,message:'User rejected'}})
 const result=open()
 await Promise.resolve()
 await nodes.pickVarial.onclick()
 assert.match(nodes.walletStatus.textContent,/declined.*4001/)
 assert.equal(reads,1)
 api.requestAccess=async()=>({address:''})
 api.getAddress=async()=>({address:''})
 await nodes.pickVarial.onclick()
 assert.match(nodes.walletStatus.textContent,/no address/)
 nodes.walletClose.onclick()
 assert.equal(await result,null)
})
test('closing while checking access prevents a late permission prompt',async()=>{
 const {open,nodes,api}=setup()
 let finish,requests=0
 api.isConnected=async()=>({isConnected:true})
 api.getAddress=()=>new Promise(resolve=>{finish=resolve})
 api.requestAccess=async()=>{requests++}
 const result=open()
 await Promise.resolve()
 const click=nodes.pickVarial.onclick()
 nodes.walletClose.onclick()
 finish({address:''})
 await click
 assert.equal(await result,null)
 assert.equal(requests,0)
})
test('new site requests permission directly on click and distinguishes absent permission',async()=>{
 const {open,nodes,api}=setup()
 api.isConnected=async()=>({isConnected:true})
 api.isAllowed=async()=>({isAllowed:false})
 api.getAddress=async()=>({address:''})
 let calls=0
 api.requestAccess=async()=>{calls++;return {address:''}}
 const result=open()
 await new Promise(resolve=>setImmediate(resolve))
 const click=nodes.pickVarial.onclick()
 assert.equal(calls,1)
 await click
 assert.match(nodes.walletStatus.textContent,/not granted access/)
 nodes.walletClose.onclick()
 assert.equal(await result,null)
})
test('permission granted before account becomes available needs only one prompt',async()=>{
 const {open,nodes,api}=setup()
 let calls=0,reads=0
 api.isConnected=async()=>({isConnected:true})
 api.isAllowed=async()=>({isAllowed:calls>0})
 api.getAddress=async()=>({address:reads++?'approved':''})
 api.requestAccess=async()=>{calls++;return {address:''}}
 const result=open()
 await new Promise(resolve=>setImmediate(resolve))
 await nodes.pickVarial.onclick()
 assert.equal(await result,'approved')
 assert.equal(calls,1)
})
test('request permission on click and read the account without a second popup',async()=>{
 const {open,nodes,api}=setup()
 const calls=[]
 api.isConnected=async()=>({isConnected:true})
 api.isAllowed=async()=>({isAllowed:false})
 api.setAllowed=async()=>{calls.push('permission');return {isAllowed:true}}
 api.getAddress=async()=>{calls.push('address');return {address:'selected'}}
 api.requestAccess=async()=>{calls.push('extra')}
 const result=open()
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls,[])
 const click=nodes.pickVarial.onclick()
 assert.deepEqual(calls,['permission'])
 await click
 assert.equal(await result,'selected')
 assert.deepEqual(calls,['permission','address'])
})
test('empty permission response requires a fresh click before the alternate request',async()=>{
 const {open,nodes,api}=setup()
 let prompts=0
 api.isConnected=async()=>({isConnected:true})
 api.isAllowed=async()=>({isAllowed:false})
 api.setAllowed=async()=>({isAllowed:false})
 api.requestAccess=async()=>{prompts++;return {address:'approved'}}
 const result=open()
 await new Promise(resolve=>setImmediate(resolve))
 await nodes.pickVarial.onclick()
 assert.equal(prompts,0)
 assert.equal(nodes.varialState.textContent,'Request address')
 await nodes.pickVarial.onclick()
 assert.equal(await result,'approved')
 assert.equal(prompts,1)
})
