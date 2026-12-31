import './web/factory.js'
import {rpc,Networks,Asset,Contract,nativeToScVal} from '@stellar/stellar-sdk'
import {ledgerRead} from './web/ledger.mjs'
import {advance,serialize,unpack} from './web/history.mjs'
import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:30000})
const factory=new Contract(globalThis.VEIL_FACTORY)
const output='web/swap-index.json'
const file='.veil-history.json'
if(process.argv[2]&&!/^[1-9][0-9]{0,5}$/.test(process.argv[2]))throw Error('Expected a positive batch length')
const db=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):existsSync(output)?JSON.parse(readFileSync(output,'utf8')):{factory:factory.contractId(),sales:{}}
assert.equal(db.factory,factory.contractId())
function save(index){
 db.sales[index.id]=index
 const tmp='.veil-index-'+process.pid+'.tmp'
 writeFileSync(tmp,serialize(db))
 renameSync(tmp,file)
 console.log(index.id.slice(-6),index.through,index.trades.length,'swaps')
}
async function update(){
 assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET)
 const {latestLedger,oldestLedger}=await server.getHealth()
 const cfg=await ledgerRead(server,factory,'config')
 assert.equal(cfg.payment,Asset.native().contractId(Networks.TESTNET))
 for(let i=0;i<cfg.count;i++){
  const item=await ledgerRead(server,factory,'listing',nativeToScVal(i,{type:'u32'}))
  const {sale:id,asset}=item
  const data=await ledgerRead(server,new Contract(id),'info')
  assert(data.xlm===cfg.payment&&asset===data.asset&&data.creator===item.creator)
  if(data.state!==1)continue
  const start=Math.max(oldestLedger,id==='CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5'?6305369:oldestLedger)
  const index=unpack(db.sales[id],id,asset)??{id,asset,start,through:start-1,trades:[]}
  if(index.through+1<oldestLedger)throw Error('Ledger history unavailable from '+(index.through+1))
  await advance(server,index,Math.min(latestLedger-1,index.through+Number(process.argv[2]||Number.MAX_SAFE_INTEGER)),save)
 }
}
for(let attempt=1;attempt<=3;attempt++){
 try{await update();writeFileSync(output,serialize(db));break}
 catch(e){console.error(e.message.slice(0,160));if(attempt===3)process.exitCode=1;else await delay(1500)}
}
