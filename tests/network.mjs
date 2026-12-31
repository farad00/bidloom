import * as launchBoard from '../web/launch-board.mjs'
import {snapshot} from '../web/swap-home.mjs'
import {privateLink} from '../web/private-round.mjs'
import * as backups from '../web/backup.mjs'
import * as discovery from '../web/discovery.mjs'
import * as portfolioTools from '../web/portfolio.mjs'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import * as math from '../web/math.mjs'
const source=readFileSync('web/network.js','utf8').replace(/^import .*$/gm,'')
function mock(){
 const ids={},store=new Map(),calls=[]
 function element(){return {style:{},children:[],firstChild:{},value:'',replaceChildren(){this.children=[]},append(x){this.children.push(x)},prepend(x){this.children.unshift(x)},querySelectorAll(){return []},setAttribute(key,value){this[key]=value}}}
 const document={getElementById(id){return ids[id]??=element()},createElement:element}
 const state={network:'test',xlm:'native',submitted:0,bid:null,connections:0,items:[]}
 const who='G'+'A'.repeat(55)
 const sdk={...launchBoard,snapshot,invitation:null,setAllowed:undefined,privateLink,...backups,...discovery,evidencePanel(){},mountHistory(...args){state.markStale=args.at(-1)},recentSwaps(){},fetch:async url=>{state.faucet=url;state.balance=100000000000n;return {ok:true}},orbit:JSON.parse(readFileSync("web/orbit.json","utf8")),...portfolioTools,...math,isConnected:async()=>({isConnected:true}),
 walletPicker:(_,api)=>async()=>{const r=await api.requestAccess();await api.network();return r.address},ledgerRead:async(server,target,method,...args)=>server.read(target.call(method,...args)),document,Networks:{TESTNET:'test'},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
 isAllowed:async()=>({isAllowed:false}),Asset:{native:()=>({contractId:()=>'native'})},
 requestAccess:async()=>{state.connections++;return {address:who}},getNetworkDetails:async()=>({networkPassphrase:state.network}),getAddress:async()=>({address:who}),
 signTransaction:async()=>({signedTxXdr:'test'}),
 Address:class{toScVal(){return {toXDR:()=>Buffer.from([1])}}},
 Contract:class{constructor(id){this.id=id} contractId(){return this.id} call(name,...args){return {name,args}}},
 nativeToScVal:v=>v,scValToNative:v=>v,xdr:{ScVal:{scvBytes:b=>b}},
 TransactionBuilder:class{addOperation(op){this.op=op;return this} setTimeout(){return this} build(){return this.op} static fromXDR(){return {hash:()=>Buffer.from([state.changed?2:1])}}},
 rpc:{Api:{isSimulationSuccess:()=>true},Server:class{
 async getAccount(){return {}}
 async read(op){return op.name==='balance'?(state.balance??1234500000n):op.name==='holding'?(state.holding??0n):op.name==='config'?{payment:state.xlm,count:state.items.length}:op.name==='listing'?state.items[op.args[0]]:op.name==='info'?state.pool??{asset:'asset',creator:who,xlm:state.xlm,state:0,bids:0,lots:0n,close:BigInt(Math.floor(Date.now()/1000)+600)}:state.bid}
 async prepareTransaction(op){calls.push(op);return {hash:()=>Buffer.from([1]),toXDR:()=>''}}
 async sendTransaction(){state.submitted++;return {status:'PENDING'}}
 async getTransaction(){return state.confirmation??{status:'SUCCESS',returnValue:'C'+'B'.repeat(55)}}
 }}}
 const restore=new Function(...Object.keys(sdk),source+'\nreturn restoreWallet')(...Object.values(sdk))
 ids.contractID.value='C'+'A'.repeat(55)
 return {restore,ids,state,calls,store,connect:()=>ids.connectChain.onclick(),seal:()=>ids.ops.children.find(x=>x.textContent==='Seal bid').onclick()}
}
for(const instant of [false,true])test('creator review and confirmation '+(instant?'instant':'sealed'),async()=>{
 globalThis.VEIL_FACTORY='C'+'F'.repeat(55)
 try{
 const m=mock()
 await m.ids.newSale.onclick()
 const all=el=>[el,...el.children.flatMap(all)]
 const find=text=>all(m.ids.ops).find(x=>x.textContent===text)
 const title=all(m.ids.ops).find(x=>x.placeholder==='e.g. Moon Garden')
 const ticker=all(m.ids.ops).find(x=>x.placeholder==='MOON')
 const amount=all(m.ids.ops).find(x=>x.placeholder==='10')
 const review=find('Review launch →')
 assert.equal(m.state.connections,0)
 m.state.balance=2000000000n
 if(instant)all(m.ids.ops).find(x=>x.children[0]?.textContent==='Instant market').onclick()
 title.value='Moon';ticker.value='moon';amount.value='12'
 await review.onclick()
 assert.equal(m.state.submitted,0)
 find('Edit launch').onclick()
 assert.equal(title.value,'Moon')
 assert.equal(amount.value,'12')
 review.onclick()
 await find('Connect wallet →').onclick()
 assert.equal(m.state.submitted,0)
 await find('Sign testnet launch').onclick()
 assert.equal(m.calls[0].name,'launch')
 assert.equal(m.calls[0].args[2],'MOON')
 assert.equal(m.calls[0].args[3],instant?600n:720n)
 assert.equal(m.calls[0].args[4],instant?120000000n:0n)
 assert.equal(m.ids.contractID.value,'C'+'B'.repeat(55))
 assert.equal(m.state.submitted,1)
 }finally{delete globalThis.VEIL_FACTORY}
})
test('reject wrong network before sending',async()=>{
 const m=mock();m.state.network='public';await m.connect();assert.match(m.ids.status.textContent,/Testnet/);assert.equal(m.state.submitted,0)
})
test('reject non-native payment token',async()=>{
 const m=mock();m.state.xlm='wrong';await m.connect();assert.match(m.ids.status.textContent,/native testnet/);assert.equal(m.state.submitted,0)
})
test('reject modified wallet transaction',async()=>{
 const m=mock();m.state.changed=true;await m.connect();await m.seal();assert.match(m.ids.status.textContent,/changed/);assert.equal(m.state.submitted,0)
})
test('mocked RPC receives one seal with a hash and no lot count',async()=>{
 const m=mock();await m.connect();await m.seal()
 assert.equal(m.state.submitted,1);assert.equal(m.calls[0].name,'seal')
 assert.equal(m.calls[0].args.length,2);assert.equal(m.calls[0].args[1].length,32)
 assert.match(m.ids.status.textContent,/SUCCESS/);assert.equal(m.store.size,1)
})
test('public listings and sale details open without wallet permission',async()=>{
 globalThis.VEIL_FACTORY='C'+'F'.repeat(55)
 try{
  const m=mock()
  m.state.items=[{sale:'C'+'B'.repeat(55),asset:'asset',name:'Orbit',ticker:'ORB',creator:'G'+'A'.repeat(55)}]
  await m.ids.discover.onclick()
  const row=m.ids.ops.children[0].children[0]
  assert.match(row.children[0].textContent,/Orbit/)
  await row.onclick()
  assert.match(m.ids.status.textContent,/ORB/)
  assert.equal(m.ids.ops.children[0].children[0].textContent,'Bidding')
  assert.equal(m.state.connections,0)
  await m.ids.ops.children.find(x=>x.textContent==='Connect wallet').onclick()
  assert.equal(m.state.connections,1)
  assert.equal(m.state.submitted,0)
 }finally{delete globalThis.VEIL_FACTORY}
})
test('mismatched sale is blocked before wallet access',async()=>{
 globalThis.VEIL_FACTORY='C'+'F'.repeat(55)
 try{
  const m=mock()
  m.state.items=[{sale:'C'+'B'.repeat(55),asset:'wrong',creator:'G'+'A'.repeat(55)}]
  await m.ids.discover.onclick()
  assert.match(m.ids.ops.children[0].textContent,/unavailable/)
  assert.equal(m.state.connections,0)
 }finally{delete globalThis.VEIL_FACTORY}
})
test('portfolio reads deposits and wallet balance without signing',async()=>{
 globalThis.VEIL_FACTORY='C'+'F'.repeat(55)
 try{
  const m=mock()
  m.state.items=[{sale:'C'+'B'.repeat(55),asset:'asset',creator:'G'+'A'.repeat(55),name:'Orbit',ticker:'ORB'}]
  m.state.bid={lots:0,claimed:false}
  await m.ids.portfolio.onclick()
  const tiles=m.ids.ops.children
  assert.equal(tiles[0].children[1].textContent,'123.45 XLM')
  assert.equal(tiles[1].children[1].textContent,'100 XLM')
  assert.equal(tiles[4].children[0].children[0].textContent,'Orbit')
  assert.equal(m.state.submitted,0)
 }finally{delete globalThis.VEIL_FACTORY}
})
test('trade panel sets minimum output and prevents sales above balance',async()=>{
 const m=mock()
 m.state.pool={asset:'asset',xlm:'native',state:1,bids:2,lots:160n,x:2000000000n,y:9000000000000000n}
 await m.connect()
 const form=m.ids.ops.children.find(x=>x.className==='tradePanel')
 const [tabs,pay,slippage,result,,submit]=form.children
 tabs.children[1].onclick()
 await submit.onclick()
 assert.match(m.ids.status.textContent,/Insufficient/)
 assert.equal(m.state.submitted,0)
 tabs.children[0].onclick()
 pay.children[0].value='2'
 slippage.children[0].value='10'
 pay.children[0].oninput()
 assert.match(result.textContent,/tokens/)
 await submit.onclick()
 assert.equal(m.state.submitted,1)
 assert.equal(m.calls[0].name,'swap')
 assert.equal(m.calls[0].args[1],true)
 assert.equal(m.calls[0].args[2],20000000n)
 assert.equal(m.calls[0].args[3],math.tradeQuote(m.state.pool,true,'2',10).minimum)
})
test('empty wallets require explicit Friendbot request, refresh balance without signing',async()=>{
 const m=mock()
 m.state.balance=0n
 m.state.pool={asset:'asset',xlm:'native',state:1,bids:2,lots:160n,x:2000000000n,y:9000000000000000n}
 await m.connect()
 const action=()=>m.ids.ops.children.find(x=>x.className==='tradePanel').children[5]
 assert.equal(action().textContent,'Get test XLM')
 assert.equal(m.state.faucet,undefined)
 m.state.network='public'
 await action().onclick()
 assert.equal(m.state.faucet,undefined)
 m.state.network='test'
 await action().onclick()
 assert.equal(m.state.faucet,'https://friendbot.stellar.org/?addr=G'+'A'.repeat(55))
 assert.equal(m.ids.faucet.hidden,true)
 assert.match(m.ids.wallet.textContent,/10,000 XLM/)
 assert.match(action().textContent,/Buy/)
 assert.equal(m.state.submitted,0)
})
test('a changed pool requires a new quote without signing or losing the input', async()=>{
 const m=mock()
 m.state.pool={asset:'asset',xlm:'native',state:1,bids:2,lots:160n,x:2000000000n,y:9000000000000000n}
 await m.connect()
 const panel=()=>m.ids.ops.children.find(x=>x.className==='tradePanel')
 const pay=panel().children[1].children[0]
 pay.value='3.1'
 pay.oninput()
 m.state.markStale()
 assert.equal(panel().children[5].textContent,'Refresh quote')
 await panel().children[5].onclick()
 assert.equal(m.state.submitted,0)
 assert.equal(panel().children[1].children[0].value,'3.1')
})
test('discover can search, save and remove verified listings without wallet access',async()=>{
 globalThis.VEIL_FACTORY='C'+'F'.repeat(55)
 try{
  const m=mock()
  m.state.items=[{sale:'C'+'B'.repeat(55),asset:'asset',creator:'G'+'A'.repeat(55),name:'Orbit',ticker:'ORB'}]
  await m.ids.discover.onclick()
  m.ids.query.value='missing'
  m.ids.query.oninput()
  assert.equal(m.ids.ops.children[0].className,'empty')
  m.ids.query.value='$orb'
  m.ids.query.oninput()
  m.ids.ops.children[0].children[1].onclick()
  const saved=m.ids.phases.children.find(b=>b.textContent==='Saved')
  saved.onclick()
  assert.equal(m.ids.phases.children.find(b=>b.textContent==='Saved'),saved)
  assert.equal(m.ids.ops.children[0].className,'boardCard')
  m.ids.ops.children[0].children[1].onclick()
  assert.equal(m.ids.ops.children[0].className,'empty')
  assert.equal(m.state.connections,0)
 }finally{delete globalThis.VEIL_FACTORY}
})
test('protected backup can be checked before reveal without publishing the lots',async()=>{
 const m=mock()
 const now=Math.floor(Date.now()/1000)
 m.state.pool={asset:'asset',xlm:'native',state:0,bids:0,lots:0n,close:BigInt(now+300),end:BigInt(now+600)}
 await m.connect()
 const pass='a-test-password-only'
 const form=()=>m.ids.ops.children
 const password=()=>form().find(x=>x.type==='password')
 for(const field of form().filter(x=>x.type==='password'))field.value=pass
 await m.seal()
 const blob=[...m.store.values()][0]
 assert.equal(JSON.parse(blob).format,'veil-reveal-v1')
 assert.equal(m.calls[0].args.length,2)
 m.state.bid={hash:m.calls[0].args[1],lots:0}
 m.store.clear()
 await m.connect()
 const loadFile=()=>{
  form().find(x=>x.type==='file').files=[{size:blob.length,text:async()=>blob}]
  password().value=pass
 }
 loadFile()
 await form().find(x=>x.textContent==='Check backup').onclick()
 assert.match(m.ids.status.textContent,/Backup matches/)
 assert.equal(m.state.submitted,1)
 m.state.pool.close=BigInt(now-30)
 await m.connect()
 loadFile()
 await form().find(x=>x.textContent==='Reveal my bid').onclick()
 assert.equal(m.calls[1].name,'reveal')
 assert.equal(m.calls[1].args[1],25)
})
for(const side of ['Buy','Sell','Failed'])test(side+' swap keeps the market mounted and displays its receipt',async()=>{
 const m=mock()
 m.state.pool={asset:'asset',xlm:'native',state:1,bids:2,lots:160n,x:2000000000n,y:9000000000000000n}
 m.state.holding=100000000000000n
 m.state.confirmation={status:side==='Failed'?'FAILED':'SUCCESS',returnValue:30000000n}
 await m.connect()
 const panel=m.ids.ops.children.find(x=>x.className==='tradePanel')
 const [tabs,pay,limit,,,submit]=panel.children
 if(side==='Sell')tabs.children[1].onclick()
 limit.children[0].value='100'
 pay.children[0].value=side==='Sell'?'1000000':'1'
 pay.children[0].oninput()
 await submit.onclick()
 assert.equal(m.state.submitted,1)
 assert.ok(m.ids.ops.children.includes(panel))
 const notice=panel.children.find(el=>el.className.startsWith('orderNotice'))
 assert.equal(notice.children[0].textContent,side==='Failed'?'Buy failed':side+' confirmed')
 assert.match(notice.children.at(-1).href,/testnet\/tx\/01$/)
 assert.equal(limit.children[0].value,'100')
 assert.equal(pay.children[0].value,side==='Failed'?'1':'')
 if(side!=='Failed')assert.match(notice.children[1].textContent,/3 (XLM|tokens)$/)
})
test('restores only a previously connected Testnet wallet across launches',async()=>{
 const saved=new Map()
 globalThis.sessionStorage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)}
 globalThis.VEIL_FACTORY='C'+'F'.repeat(55)
 try{
  const first=mock()
  await first.connect()
  const m=mock()
  await m.restore()
  m.state.items=['B','D'].map(t=>({sale:'C'+t.repeat(55),asset:'asset',name:t,ticker:t,creator:'G'+'A'.repeat(55)}))
  m.state.pool={asset:'asset',creator:'G'+'A'.repeat(55),xlm:'native',state:1,x:2000000000n,y:9000000000000000n}
  for(const t of ['B','D']){
   await m.ids.discover.onclick()
   await m.ids.ops.children.map(c=>c.children[0]).find(c=>c.children[0].textContent===t).onclick()
   assert.match(m.ids.wallet.textContent,/XLM/)
   assert.equal(m.ids.ops.children.find(c=>c.className==='tradePanel').children[5].textContent,'Buy '+t)
  }
  assert.equal(m.state.connections,0)
  const wrong=mock()
  wrong.state.network='other'
  await wrong.restore()
  assert.ok(!wrong.ids.wallet.textContent)
 }finally{delete globalThis.sessionStorage;delete globalThis.VEIL_FACTORY}
})
test('trade shortcuts highlight only the current amount on either side',async()=>{
 const m=mock()
 m.state.pool={asset:'asset',xlm:'native',state:1,x:2000000000n,y:9000000000000000n}
 m.state.holding=100000000000000n
 await m.connect()
 const form=m.ids.ops.children.find(x=>x.className==='tradePanel')
 const quick=form.children.find(x=>x.className==='quick')
 const active=()=>quick.children.filter(x=>x['aria-pressed']==='true').map(x=>x.textContent)
 quick.children[1].onclick()
 assert.deepEqual(active(),['5'])
 form.children[0].children[1].onclick()
 assert.deepEqual(active(),['50%'])
 for(const i of [0,1,2,3,1]){
  quick.children[i].onclick()
  assert.deepEqual(active(),[(i+1)*25+'%'])
 }
 const input=form.children[1].children[0]
 input.value='123'
 input.oninput()
 assert.deepEqual(active(),[])
 assert.equal(m.state.submitted,0)
})
test('saved sealed bid can be checked without a file and manual recovery remains available',async()=>{
 const m=mock(),now=Math.floor(Date.now()/1000)
 m.state.pool={asset:'asset',xlm:'native',state:0,bids:0,lots:0n,close:BigInt(now+300),end:BigInt(now+600)}
 await m.connect()
 const form=()=>m.ids.ops.children
 const pass='test-use-only-123'
 for(const field of form().filter(x=>x.type==='password'))field.value=pass
 await m.seal()
 m.state.bid={hash:m.calls[0].args[1],lots:0}
 await m.connect()
 const file=form().find(x=>x.type==='file')
 assert.equal(file.hidden,true)
 const unlock=form().find(x=>x.type==='password')
 const check=form().find(x=>x.textContent==='Check backup')
 unlock.value='incorrect-password'
 await check.onclick()
 assert.match(m.ids.status.textContent,/Incorrect backup/)
 assert.equal(unlock.value,'')
 unlock.value=pass
 await check.onclick()
 assert.match(m.ids.status.textContent,/Backup matches/)
 file.focus=()=>{}
 file.files=[]
 const toggle=form().find(x=>x.textContent==='Restore bid from device'&&x.onclick)
 toggle.onclick()
 assert.equal(file.hidden,false)
 await check.onclick()
 assert.match(m.ids.status.textContent,/Choose your Bidloom/)
 toggle.onclick()
 assert.equal(file.hidden,true)
 assert.equal(m.state.submitted,1)
})
