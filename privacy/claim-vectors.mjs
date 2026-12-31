import {readFileSync,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {prove} from './claim-prover.mjs'
import {bidder,bidScope} from '../web/bidder.mjs'
import {openBid} from '../web/backup.mjs'
import {prepareDelivery,sealAllocation,receiveAllocation} from '../web/allocation.mjs'
import {TransactionBuilder,Networks,scValToNative} from '@stellar/stellar-sdk'
import archive from './fixtures/testnet-settlement.json' with {type:'json'}

// Local test vectors only. Reuse archived public addresses, never live signing keys.
const require=createRequire(import.meta.url)
const dir='./target/zk/opening_js/'
const api=bidder(await require(dir+'witness_calculator.js')(readFileSync(new URL(dir+'opening.wasm',import.meta.url))))
const sale=archive.sale
const bidders=TransactionBuilder.fromXDR(archive.receipts.deploy.envelope,Networks.TESTNET).operations[0].func.createContractV2().constructorArgs().slice(0,2).map(x=>scValToNative(x))
const lots=[30,50],scope=[],nonce=[],users=[]
for(const [slot,account] of bidders.entries()){
 const context={sale,slot,account}
 const password=randomBytes(32).toString('hex')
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
const packets=[batch.packet]
const vault={funded:true,withdrawn:[0n,0n]}
for(const [i,{context,password,bid,delivery}] of users.entries()){
 const paid=BigInt(lots[i])*10000000n
 const envelope=await sealAllocation(context,bid,delivery.recipient,paid)
 const backup=await receiveAllocation(api,context,delivery.backup,password,round,envelope)
 for(const amount of (i===0?[100000000000000n,200000000000000n]:[500000000000000n])){
  const {packet}=await api.withdrawal(context,backup,password,round,vault,amount,prove)
  packets.push(packet)
  vault.withdrawn[i]+=amount
 }
 assert.equal((await api.recover(context,backup,password,round,vault)).available,0n)
 await assert.rejects(api.withdrawal(context,backup,password,round,vault,1n,prove),/amount/)
}
writeFileSync('privacy/target/claims.bin',Buffer.concat(packets))
console.log('Verified settlement, encrypted recovery and three withdrawals locally')
process.exit(0)
