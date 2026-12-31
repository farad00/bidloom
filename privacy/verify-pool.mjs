import {rpc,Networks,Address,Contract,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk'
import {readFileSync,writeFileSync} from 'node:fs'
import {decodeSwap,serialize} from '../web/history.mjs'
import {ledgerRead} from '../web/ledger.mjs'
import assert from 'node:assert/strict'
const s=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:25000})
s.httpClient.defaults.adapter='fetch'
const state=JSON.parse(readFileSync('privacy/target/traders-v1.json'))
assert.equal((await s.getNetwork()).passphrase,Networks.TESTNET)
async function confirmed(key){
 const {hash,ledger}=state.tx[key]
 let r;for(let i=0;i<3;i++)try{r=await s.getTransaction(hash);break}catch(e){if(i===2)throw e}
 assert.equal(r.status,'SUCCESS')
 assert.equal(r.ledger,ledger)
 const tx=TransactionBuilder.fromXDR(r.envelopeXdr,Networks.TESTNET)
 assert.equal(tx.hash().toString('hex'),hash)
 const op=tx.operations[0].func.invokeContract()
 return {hash,ledger,r,op}
}
for(const side of ['buy','sell']){
 if(!state.tx[side+'Execute']?.ledger)continue
 const {executor}=state[side]
 const {hash,r,op}=await confirmed(side+'Execute')
 assert.equal(Address.fromScAddress(op.contractAddress()).toString(),executor)
 const swap=decodeSwap(r,state.pool,state.asset,hash)
 assert(swap&&swap.trader===executor&&swap.buy===(side==='buy'))
 console.log('Confirmed trade',serialize(swap))
 const round=await ledgerRead(s,new Contract(executor),'info')
 if(!round.paid.every(Boolean)){console.log('Payouts still pending',round.paid);continue}
 const redemptions=[]
 for(const i of [0,1,2,3]){
  const result=await confirmed(side+'Redeem'+i)
  assert.equal(Address.fromScAddress(result.op.contractAddress()).toString(),executor)
  assert.equal(result.op.functionName().toString(),'redeem')
  const [slot,amount,refund]=result.op.args().map(v=>scValToNative(v))
  assert.equal(slot,i)
  redemptions.push({envelope:result.r.envelopeXdr.toXDR("base64"),hash:result.hash,ledger:result.ledger,amount,refund})
 }
 assert.equal(redemptions.reduce((v,t)=>v+t.amount,0n),swap.buy?swap.tokens:swap.xlm)
 assert.equal(redemptions.reduce((v,t)=>v+t.refund,0n),4n*round.deposit-(swap.buy?swap.xlm:swap.tokens))
 assert.equal(round.input_left+round.output_left,0n)
 writeFileSync('privacy/target/'+side+'-confirmed.json',serialize({swap,redemptions,envelope:r.envelopeXdr.toXDR('base64'),accounts:round.traders,orders:round.orders.map(o=>o.toString('hex')),deadline:round.deadline,deposit:round.deposit}))
 console.log('Four redemptions reconciled',side)
}
