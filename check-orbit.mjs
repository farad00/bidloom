import './web/factory.js'
import {Address,Asset,Contract,Networks,rpc,nativeToScVal} from '@stellar/stellar-sdk'
import {ledgerRead} from './web/ledger.mjs'
import {unit,format} from './web/math.mjs'
import {position} from './web/portfolio.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const rpcServer=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:15000})
const read=(target,...args)=>ledgerRead(rpcServer,new Contract(target),...args)
const proof=JSON.parse(readFileSync('web/orbit.json','utf8'))
const ids=['GCAMKSFJ6ZKGWEC5C6SSKDWND56URY3F7YZOTZULQB6EMU3EAYDFYCUO','GAANAA67KPRYZQUCV3W6T7NYBQ6BVMEWHNXHTJCZ7JK7TTFRLUUQC74L']
const key=id=>new Address(id).toScVal()
try{
 assert.equal((await rpcServer.getNetwork()).passphrase,Networks.TESTNET)
 const listing=await read(globalThis.VEIL_FACTORY,'listing',nativeToScVal(1,{type:'u32'}))
 assert.equal(listing.sale,proof.sale)
 const s=await read(proof.sale,'info')
 assert.equal(s.xlm,Asset.native().contractId(Networks.TESTNET))
 assert.equal(s.asset,listing.asset)
 assert.equal(s.creator,ids[0])
 const holding=id=>read(s.asset,'holding',key(id))
 const pool=await holding(proof.sale)
 const balances=await Promise.all(ids.map(async id=>{
  const b=await read(proof.sale,'bid',key(id))
  const p=position(s,b,await holding(id),id)
  console.log(id.slice(-6),p.action,format(p.holding),'VORB',b.lots,'lots',b.claimed?'claimed':'unclaimed')
  return p.holding
 }))
 console.log('Pool reserves',format(s.x),'XLM',format(s.y),'VORB')
 assert.equal(pool+balances[0]+balances[1],1000000000n*unit,'Supply has moved outside these three addresses')
 if(s.state===1&&balances.every(x=>x>0n))assert.equal(pool,s.y)
 console.log('Verified supply across sale and both bidders.')
}catch(e){console.error(e.message.slice(0,180));process.exitCode=1}
