import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {auctionClient} from './auction-client.mjs'
import {Asset,Networks,Operation,scValToNative,xdr,TransactionBuilder} from '@stellar/stellar-sdk'
import archive from './fixtures/testnet-settlement.json' with {type:'json'}
import orbit from '../web/orbit.json' with {type:'json'}

const wasm=readFileSync('privacy/target/claims.wasm')
const client=await auctionClient(wasm,archive.sale)
const bidders=TransactionBuilder.fromXDR(archive.receipts.deploy.envelope,Networks.TESTNET).operations[0].func.createContractV2().constructorArgs().slice(0,2).map(v=>scValToNative(v))
const token=orbit.sale // address for offline constructor encoding only
const native=Asset.native().contractId(Networks.TESTNET)
const args=client.constructorArgs(...bidders,100n,200n,token,bidders[0])
assert.deepEqual(args.map(v=>scValToNative(v)),[...bidders,100n,200n,native,token,bidders[0]])
assert.throws(()=>client.constructorArgs(...bidders,100n,200n,native,bidders[0]),/reserve/)
function decode(op,name){
 const parsed=Operation.fromXDRObject(xdr.Operation.fromXDR(op.toXDR()))
 const invoke=parsed.func.invokeContract()
 assert.equal(invoke.functionName().toString(),name)
 return invoke.args().map(v=>scValToNative(v))
}
for(const name of ['vault','fund','reclaim'])assert.deepEqual(decode(client[name](),name),[])
const raw=readFileSync('privacy/fixtures/claims.bin')
const round={bidders,bids:[raw.subarray(1216,1248),raw.subarray(1248,1280)],notes:[],cancelled:false}
const [,a,b,total]=decode(await client.settle(round,raw.subarray(0,1440)),'settle')
assert.equal(total,800000000n)
round.notes=[a,b]
const vault={funded:true,withdrawn:[0n,0n]}
for(const [i,slot] of [0,0,1].entries()){
 const start=1440+i*1152,packet=raw.subarray(start,start+1152)
 const amount=[1n,2n,5n][i]*100000000000000n
 const request={slot,amount,packet}
 const [index,value,proof]=decode(await client.withdraw(round,vault,request),'withdraw')
 assert.equal(index,slot)
 assert.equal(value,amount)
 assert.deepEqual(Buffer.concat([proof.a,proof.b,proof.c]),packet.subarray(768,1024))
 const changed=Buffer.from(packet)
 changed[0]^=1
 await assert.rejects(client.withdraw(round,vault,{...request,packet:changed}),/key/)
 await assert.rejects(client.withdraw(round,vault,{...request,amount:amount+1n}),/mismatched/)
 vault.withdrawn[slot]+=amount
 await assert.rejects(client.withdraw(round,vault,request),/Stale/)
}
console.log('Verified unsigned Testnet withdrawal calls, key pinning and stale-proof rejection')
