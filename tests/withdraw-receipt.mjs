import test from 'node:test'
import assert from 'node:assert/strict'
import {Networks,TransactionBuilder} from '@stellar/stellar-sdk'
import {withdrawals} from '../web/claims.mjs'
import data from '../privacy/fixtures/testnet-claims.json' with {type:'json'}
import {confirmedWithdrawal,carryBalance,showWithdrawal} from '../web/withdraw-receipt.mjs'

test('only matching successful Testnet withdrawals receive a receipt',()=>{
 for(const {name,slot,amount} of withdrawals(data)){
  const envelopeXdr=data.receipts[name].envelope
  const tx=TransactionBuilder.fromXDR(envelopeXdr,Networks.TESTNET)
  const hash=tx.hash().toString('hex')
  const ctx={sale:data.sale,account:data.bidders[slot],slot}
  const result={status:'SUCCESS',envelopeXdr,ledger:12}
  assert.deepEqual(confirmedWithdrawal(result,hash,ctx),{hash,units:amount,ledger:12})
  for(const status of ['FAILED','NOT_FOUND','PENDING'])
   assert.equal(confirmedWithdrawal({...result,status},hash,ctx),null)
  for(const change of [{slot:1-slot},{account:'wrong'},{sale:'wrong'}])
   assert.equal(confirmedWithdrawal(result,hash,{...ctx,...change}),null)
  assert.equal(confirmedWithdrawal(result,'wrong',ctx),null)
 }
})
test('receipt separates the last transfer from total withdrawals and locks the balance',t=>{
 t.mock.timers.enable({apis:['Date','setTimeout']})
 globalThis.document=new EventTarget()
 globalThis.window=new EventTarget()
 t.after(()=>{delete globalThis.document;delete globalThis.window})
 const node=()=>({children:[],style:{},isConnected:true,classList:{add(){}},setAttribute(){},replaceChildren(){this.children=[]}})
 const card=node()
 function child(parent,tag,textContent){
  const el={...node(),tag,textContent}
  parent.children.push(el)
  return el
 }
 const receipt={hash:'abc',units:10000000n}
 const info={receipt,account:'account',sale:'sale',total:30000000n}
 for(const [tokens,expected] of [[50000000n,'2 VCLM'],[30000000n,'0 VCLM']]){
  carryBalance('abc',{active:()=>true,tokens,expiresAt:Date.now()+9000})
  showWithdrawal(card,child,info)
  assert.equal(card.children[1].textContent,'1')
  assert.match(card.children[4].href,/tx\/abc$/)
  const line=card.children.at(-1)
  assert.equal(line.children[1].textContent,expected)
  t.mock.timers.tick(9000)
  assert.match(line.textContent,/Check your allocation/)
 }
 showWithdrawal(card,child,{...info,receipt:null})
 assert.equal(card.children[1].textContent,'3')
 assert.match(card.children[4].href,/contract\/sale$/)
})
