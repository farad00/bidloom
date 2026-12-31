import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {Operation,scValToNative,xdr,Asset,Networks} from '@stellar/stellar-sdk'
import {auctionClient} from './auction-client.mjs'
import {verifyBids} from '../web/evidence.mjs'
import orbit from '../web/orbit.json' with {type:'json'}

const escrow=process.env.VEIL_ESCROW_WASM
const wasm=readFileSync(escrow||process.env.VEIL_AUCTION_WASM)
const client=await auctionClient(wasm,orbit.sale)
const packet=readFileSync('privacy/fixtures/vorb-batch.bin')
const bidders=(await verifyBids()).map(r=>r.account)
const bids=[packet.subarray(1216,1248),packet.subarray(1248,1280)]
const round={bidders,bids,notes:[],cancelled:false}
function decode(op,name){
 const parsed=Operation.fromXDRObject(xdr.Operation.fromXDR(op.toXDR()))
 const invoke=parsed.func.invokeContract()
 assert.equal(invoke.functionName().toString(),name)
 return invoke.args().map(v=>scValToNative(v))
}
const expected=[...bidders,100n,200n]
if(escrow){
 expected.push(Asset.native().contractId(Networks.TESTNET))
 assert.deepEqual(decode(client.escrow(),'escrow'),[])
 for(const i of [0,1])assert.deepEqual(decode(client.refund(i),'refund'),[i])
 assert.throws(()=>client.refund(2),/slot/)
}else assert.equal(client.refund,undefined)
assert.deepEqual(client.constructorArgs(...bidders,100n,200n).map(v=>scValToNative(v)),expected)
for(const [i,bid] of bids.entries()){
 assert.deepEqual(decode(client.register(i,bid.toString('hex')),'register_bid'),[i,bid])
}
assert.deepEqual(decode(client.info(),'info'),[])
assert.deepEqual(decode(client.cancel(),'cancel'),[])
const [proof,first,second,total]=decode(await client.settle(round,packet),'settle')
assert.deepEqual(Buffer.concat([proof.a,proof.b,proof.c,first,second]),Buffer.concat([packet.subarray(960,1216),packet.subarray(1280,1344)]))
assert.equal(total,1000000000n)
await assert.rejects(client.settle({...round,bidders:bidders.toReversed()},packet),/bidder/)
await assert.rejects(client.settle({...round,bids:bids.toReversed()},packet),/bid mismatch/)
await assert.rejects(client.settle({...round,cancelled:true},packet),/Invalid round/)
const altered=Buffer.from(packet)
altered[0]^=1
await assert.rejects(client.settle(round,altered),/key/)
console.log('Unsigned auction operations passed SDK encoding and XDR decoding checks')
