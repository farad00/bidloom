import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkedReceipts} from '../web/proof.mjs'
import archive from '../privacy/fixtures/testnet-settlement.json' with {type:'json'}
import {readFileSync} from 'node:fs'

test('Testnet proof page matches the two commitments and outputs in the settlement packet',()=>{
 const packet=readFileSync('privacy/fixtures/testnet-settlement.bin')
 const r=checkedReceipts()
 assert.equal([...r.bids,...r.notes].join(''),packet.subarray(1216,1344).toString('hex'))
 assert.equal(r.raised,1000000000n)
 assert(r.close<=BigInt(archive.receipts.settle.createdAt))
 assert(r.expiry>BigInt(archive.receipts.settle.createdAt))
})
test('Reject a swapped bid receipt and a different network',()=>{
 const copy=structuredClone(archive)
 copy.receipts.bid0=copy.receipts.bid1
 assert.throws(()=>checkedReceipts(copy),/disagree/)
 assert.throws(()=>checkedReceipts({...archive,network:'wrong'}),/disagree/)
})
import {claimsTotals} from '../web/claims.mjs'
import claims from '../privacy/fixtures/testnet-claims.json' with {type:'json'}
test('archived withdrawals are bound to the claims contract and bidder',()=>{
 const totals=claimsTotals()
 assert.equal(totals[0],300000000000000n)
 const edited=structuredClone(claims)
 edited.receipts.withdraw1.hash='0'.repeat(64)
 assert.throws(()=>claimsTotals(edited),/Invalid withdrawal/)
})
import {verifyClaims,verifyProof} from '../web/verify-claims.mjs'
import {claimCall,withdrawals} from '../web/claims.mjs'
import {bidScope} from '../web/bidder.mjs'
import keys from '../web/verification-keys.json' with {type:'json'}

test('browser keys match both Soroban verifier keys',()=>{
 for(const kind of ['batch','withdraw'])assert.equal(keys[kind],readFileSync('privacy/fixtures/'+kind+'.vk','hex'))
})
test('verify public settlement and sequential claims from actual Testnet envelopes',async()=>{
 const results=[]
 assert.deepEqual(await verifyClaims(claims,k=>results.push(k)),claimsTotals())
 assert.deepEqual(results,['settle',...withdrawals(claims).map(w=>w.name)])
})
test('withdrawal proof binds exact amount and prior withdrawals',async()=>{
 const [one,two]=withdrawals(claims)
 const [,note]=claimCall(claims,'settle','settle')
 const scope=await bidScope(claims.sale,0,claims.bidders[0])
 const check=(prior,n)=>verifyProof('withdraw',two.proof,[BigInt('0x'+note.toString('hex')),scope,prior,n])
 assert.throws(()=>check(0n,two.amount),/did not verify/)
 assert.throws(()=>check(one.amount,two.amount+1n),/did not verify/)
})
import {checkedSignature} from '../web/invite.mjs'
import {Networks,TransactionBuilder} from '@stellar/stellar-sdk'
test('Varial submission accepts the signed Testnet bid and rejects a changed transaction, network or account',()=>{
 const tx=(id,net=Networks.TESTNET)=>TransactionBuilder.fromXDR(claims.receipts[id].envelope,net)
 const first=tx('bid0')
 const xdr=claims.receipts.bid0.envelope
 assert.equal(checkedSignature(first,claims.bidders[0],xdr).hash().toString('hex'),claims.receipts.bid0.hash)
 assert.throws(()=>checkedSignature(first,claims.bidders[1],xdr))
 assert.throws(()=>checkedSignature(first,claims.bidders[0],claims.receipts.refund0.envelope))
 assert.throws(()=>checkedSignature(tx('bid0',Networks.PUBLIC),claims.bidders[0],xdr))
 const unsigned=tx('bid0')
 unsigned.signatures.length=0
 assert.throws(()=>checkedSignature(first,claims.bidders[0],unsigned.toXDR()))
})
