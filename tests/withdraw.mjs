import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Worker} from 'node:worker_threads'
import {Networks,TransactionBuilder} from '@stellar/stellar-sdk'
import {withdrawalCall,operationLabel,parseWithdrawal,verifiedProof,workerBody} from '../web/withdraw.mjs'
import {withdrawals} from '../web/claims.mjs'
import data from '../privacy/fixtures/testnet-claims.json' with {type:'json'}
test('exact VCLM amounts and available balance',()=>{
 assert.equal(parseWithdrawal('0.0000001',1n),1n)
 assert.equal(parseWithdrawal('100000000',10n**15n),10n**15n)
 for(const n of ['0','-1','1.00000001','1e1','1.1','NaN',''])assert.throws(()=>parseWithdrawal(n,10000000n))
})
test('withdrawal operations match both signed Testnet receipts',()=>{
 const rows=withdrawals(data)
 assert.equal(rows.length,2)
 for(const {name,slot,amount,proof} of rows){
  const tx=TransactionBuilder.fromXDR(data.receipts[name].envelope,Networks.TESTNET)
  const op=withdrawalCall(data.sale,slot,amount,proof)
  assert.deepEqual(op.body().invokeHostFunctionOp().hostFunction().toXDR(),tx.operations[0].func.toXDR())
  assert.match(operationLabel(op),/^Withdraw .* VCLM/)
 }
})
test('browser prover builds a real proof accepted by the pinned withdrawal key',async()=>{
 const load=name=>readFileSync('web/public/prover/'+name)
 const worker=new Worker("const {parentPort}=require('node:worker_threads');globalThis.self=globalThis;self.postMessage=v=>parentPort.postMessage(v);\n"+load('snarkjs.min.js')+'\n;'+workerBody+";parentPort.on('message',data=>self.onmessage({data}))",{eval:true})
 try{
  const inputs={scope:1n,prior:0n,amount:1n,nonce:2n,paid:10n}
  const result=await new Promise((resolve,reject)=>{
   worker.once('error',reject)
   worker.once('message',resolve)
   worker.postMessage({inputs,wasm:load('withdraw.wasm'),key:load('withdraw.zkey')})
  })
  assert.deepEqual(verifiedProof(result).signals.slice(1),[1n,0n,1n])
  result.publicSignals[3]='2'
  assert.throws(()=>verifiedProof(result))
 }finally{await worker.terminate()}
})
