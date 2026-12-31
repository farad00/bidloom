import trades from './trade-receipts.json' with {type:'json'}
import {amount} from './portfolio.mjs'
import {verifyTrade} from './verify-trade.mjs'
export function tradePanel(root,child){
 const panel=child(root,'section',null,'volumePanel proofLinks proofIntro')
 child(panel,'small','VORB / XLM   ·   STELLAR TESTNET')
 child(panel,'h3','Pooled trades')
 child(panel,'p','Check that two four-person swaps and all eight payouts match their recorded orders.')
 const controls=child(panel,'div',null,'verifyControls')
 const button=child(controls,'button','Verify trade proofs')
 const status=child(controls,'span','10 proofs ready')
 status.setAttribute('role','status')
 button.onclick=async()=>{
  button.disabled=true
  let n=0
  status.className=''
  try{
   for(const t of trades)await verifyTrade(t,async()=>{
    status.textContent='Verified '+(++n)+' of 10 proofs'
    await new Promise(resolve=>setTimeout(resolve,30))
   })
   status.textContent='10 proofs verified. Both swaps and all eight payouts match.'
   status.className='matched'
  }catch{status.className="failed";status.textContent='Verification failed. Refresh and check the transaction links.'}
  finally{button.disabled=false}
 }
 const receipts=child(panel,'details',null,'proofReceipts')
 child(receipts,'summary','Swap receipts')
 for(const {swap} of trades){
  const link=child(receipts,'a',null)
  link.href='https://stellar.expert/explorer/testnet/tx/'+swap.hash
  link.target='_blank'
  link.rel='noopener noreferrer'
  const tokens=amount(BigInt(swap.tokens))+' VORB',xlm=amount(BigInt(swap.xlm))+' XLM'
  child(link,'span',swap.buy?'Buy · '+xlm+' → '+tokens:'Sell · '+tokens+' → '+xlm)
  child(link,'span','Ledger '+swap.ledger+' ↗')
 }
}
