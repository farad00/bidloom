import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {verifyBids} from '../web/evidence.mjs'
const require=createRequire(import.meta.url)
const build=require('./target/zk/batch_js/witness_calculator.js')
const code=readFileSync('privacy/target/zk/batch_js/batch.wasm')
const records=await verifyBids()
const witness=async(lots,scope=[1,2],nonce=[10,20])=>{
 const calc=await build(code)
 return (await calc.calculateWitness({lots,scope,nonce},true)).slice(1,8)
}
test('archived bids produce two bound outputs and the actual 100 XLM total',async()=>{
 const amounts=records.map(r=>r.lots)
 const values=await witness(amounts)
 assert.deepEqual(values.slice(4),[1000000000n,1n,2n])
 const edited=await witness(amounts,[3,2])
 assert.notEqual(values[0],edited[0])
 assert.notEqual(values[2],edited[2])
 assert.equal(values[1],edited[1])
 assert.equal(values[3],edited[3])
 const salted=await witness(amounts,[1,2],[11,20])
 assert.notEqual(values[0],salted[0])
 assert.notEqual(values[2],salted[2])
})
test('funding cap and minimum',async()=>{
 for(const lots of [[1,1],[37,63],[100,1],[99,99],[1,100]]){
  assert.equal((await witness(lots))[4],BigInt(Math.min(100,lots[0]+lots[1]))*10000000n)
 }
})
test('out of range lots and oversized randomness are rejected',async()=>{
 for(const lots of [[0,80],[80,101],[-1,10],[300,1]])await assert.rejects(witness(lots))
 await assert.rejects(witness([1,2],[1,2],[1n<<248n,3]))
})
