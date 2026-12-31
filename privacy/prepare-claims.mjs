import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'

import assert from 'node:assert/strict'
import {prove} from './claim-prover.mjs'
import {bidder,bidScope} from '../web/bidder.mjs'
import {openBid} from '../web/backup.mjs'
import {prepareDelivery,sealAllocation,receiveAllocation} from '../web/allocation.mjs'



const require=createRequire(import.meta.url)
const dir='./target/zk/opening_js/'
const api=bidder(await require(dir+'witness_calculator.js')(readFileSync(new URL(dir+'opening.wasm',import.meta.url))))
export async function prepare(sale,bidders,passwordFor){
const lots=[30,50],scope=[],nonce=[],users=[]
for(const [slot,account] of bidders.entries()){
 const context={sale,slot,account}
 const password=passwordFor(slot)
 const {bid,backup}=await api.prepare(context,lots[slot],password)
 const delivery=await prepareDelivery(context,backup,password)
 const record=await openBid(backup,password,sale,account)
 scope.push(await bidScope(sale,slot,account))
 nonce.push(BigInt('0x'+record.salt))
 users.push({context,password,bid,delivery})
}
const batch=await prove('batch',{lots,nonce,scope})
const words=batch.signals.map(n=>n.toString(16).padStart(64,'0'))
const round={bidders,bids:words.slice(0,2),notes:words.slice(2,4)}
assert.equal(batch.signals[4],800000000n)
const packets=[batch.packet],backups=[]
const vault={funded:true,withdrawn:[0n,0n]}
for(const [i,{context,password,bid,delivery}] of users.entries()){
 const paid=BigInt(lots[i])*10000000n
 const envelope=await sealAllocation(context,bid,delivery.recipient,paid)
 const backup=await receiveAllocation(api,context,delivery.backup,password,round,envelope)
 backups.push(backup)
 for(const amount of (i===0?[100000000000000n,200000000000000n]:[500000000000000n])){
  const {packet}=await api.withdrawal(context,backup,password,round,vault,amount,prove)
  packets.push(packet)
  vault.withdrawn[i]+=amount
 }
 assert.equal((await api.recover(context,backup,password,round,vault)).available,0n)
 await assert.rejects(api.withdrawal(context,backup,password,round,vault,1n,prove),/amount/)
}
return {backups,packets:packets.map(b=>b.toString('base64'))}
}
