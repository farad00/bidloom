import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {generateKeyPairSync,privateDecrypt} from 'node:crypto'
import {Contract,Networks,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk'
import {orderHash,deposit,orderMinimum,encryptOrder,phase,operation,hex,pool,asset} from '../web/pool-order.mjs'
import {poolScopes} from '../web/pool-batch.mjs'
import trades from '../web/trade-receipts.json' with {type:'json'}
import {createRequire} from 'node:module'
const builder=createRequire(import.meta.url)('../privacy/target/zk/pool_js/witness_calculator.js')
const t=trades[0]
const executor=t.swap.trader
const scope=(await poolScopes({executor,pool,asset,accounts:t.accounts,round:1n,buy:true,deadline:BigInt(t.deadline)}))[3]
const call=envelope=>TransactionBuilder.fromXDR(envelope,Networks.TESTNET).operations[0].func.invokeContract()
test('wallet claim exactly reproduces signed Testnet slot 3 redemption',()=>{
 const original=call(t.redemptions[3].envelope)
 const [,amount,refund,proof]=original.args().map(a=>scValToNative(a))
 const notes=scValToNative(call(t.envelope).args()[1])
 const ctx={action:'Redeem',b:{notes},scope,contract:new Contract(executor)}
 const claim={amount,refund,proof:Object.fromEntries(Object.entries(proof).map(([k,v])=>[k,hex(v)]))}
 assert.deepEqual(operation(ctx,'Redeem',claim).body().invokeHostFunctionOp().hostFunction().invokeContract().toXDR(),original.toXDR())
 assert.throws(()=>operation(ctx,'Redeem',{...claim,refund:refund+1n}))
 assert.throws(()=>operation(ctx,'Refund'))
})
test('refund opens only at incomplete close or strictly after deadline',()=>{
 const b={close:10n,deadline:15n,orders:[...t.orders],notes:[],paid:[false,false,false,false]}
 assert.equal(phase(b,15n),'Waiting')
 assert.equal(phase(b,16n),'Refund')
 b.orders[1]=null
 assert.equal(phase(b,9n),'Waiting')
 assert.equal(phase(b,10n),'Refund')
 b.orders[3]=null
 assert.equal(phase(b,10n),'Closed')
 assert.equal(phase(b,9n),'Register')
})
test('encrypted wallet order round trip and commitment agree with the four-order circuit',async()=>{
 const x=BigInt(t.swap.x)-BigInt(t.swap.xlm),y=BigInt(t.swap.y)+BigInt(t.swap.tokens)
 const size=[500000n,1000000n,1500000n,1200000n]
 const minimum=[1n,1n,1n,orderMinimum(x,y,size[3])]
 const nonce=[1n,2n,3n,4n]
 const wasm=name=>readFileSync('privacy/target/zk/'+name+'_js/'+name+'.wasm')
 const calc=await builder(wasm('pool'))
 const w=await calc.calculateWitness({scope:[1n,2n,3n,scope],deposit,x,y,size,minimum,nonce},true)
 const args=[scope,size[3],minimum[3],nonce[3]]
 assert.equal(await orderHash(wasm('order'),...args),w[4].toString(16).padStart(64,'0'))
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072})
 const enc=await encryptOrder(publicKey.export({type:'spki',format:'der'}).toString('base64'),...args)
 assert.equal(enc.length,512)
 assert.equal(privateDecrypt({key:privateKey,oaepHash:'sha256'},Buffer.from(enc,'base64')).toString(),args.join('|'))
 assert.throws(()=>orderMinimum(x,y,deposit+1n))
})
