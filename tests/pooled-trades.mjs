import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyTrade} from '../web/verify-trade.mjs'
import {initialHistory} from '../web/sync.mjs'
import trades from '../web/trade-receipts.json' with {type:'json'}
test('confirmed pooled swaps and eight redemption proofs verify from Testnet envelopes',async()=>{
 assert.deepEqual(trades.map(t=>t.swap.buy),[true,false])
 for(const batch of trades){
  let n=0
  await verifyTrade(batch,async()=>n++)
  assert.equal(n,5)
 }
})
test('receipt checks bind amounts, order commitments and refund totals', async()=>{
 const bad=structuredClone(trades[0])
 bad.swap.xlm='1'
 await assert.rejects(verifyTrade(bad))
 const order=structuredClone(trades[0])
 order.orders.reverse()
 await assert.rejects(verifyTrade(order))
 const claim=structuredClone(trades[0])
 claim.redemptions[0].amount='1'
 await assert.rejects(verifyTrade(claim))
})
test('VORB history contains each batch once',()=>{
 const history=initialHistory('CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5','CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD')
 for(const {swap} of trades)assert.equal(history.trades.filter(t=>t.hash===swap.hash).length,1)
})
test('payout verification rejects notes that differ from the executor',async()=>{
 await assert.rejects(verifyTrade(trades[0],undefined,Array(4).fill(Buffer.alloc(32))),/Invalid trade receipt/)
})
