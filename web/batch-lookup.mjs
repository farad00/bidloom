import {Contract,scValToNative} from '@stellar/stellar-sdk'
import {Buffer} from 'buffer'
import receipts from './trade-receipts.json' with {type:'json'}
import {verifyTrade} from './verify-trade.mjs'
import {amount} from './portfolio.mjs'

const code='caa65a1c14ac00f756cccaa7dd40214da8136296ae6033269591fb195d7765d6'
export async function settledBatch(server,receipt,wallet){
 const target=new Contract(receipt.swap.trader)
 const {entries,latestLedger}=await server.getLedgerEntries(target.getFootprint())
 const instance=entries[0]?.val.contractData().val().instance()
 if(instance?.executable().wasmHash().toString('hex')!==code)throw Error('Unexpected executor')
 const state=instance.storage().find(p=>p.key().switch().name==='scvU32'&&p.key().u32()===0)
 const b=scValToNative(state.val())
 if(b.buy!==receipt.swap.buy||b.deposit!==BigInt(receipt.deposit)||b.deadline!==BigInt(receipt.deadline)||
    b.input_left!==0n||b.output_left!==0n||b.notes.length!==4||
    !receipt.accounts.every((a,i)=>a===b.traders[i]&&b.paid[i]===true&&Buffer.from(b.orders[i]).toString('hex')===receipt.orders[i]))
  throw Error('Ledger mismatch')
 await verifyTrade(receipt,async()=>new Promise(resolve=>setTimeout(resolve,0)),b.notes)
 const slot=b.traders.indexOf(wallet)
 return {latestLedger,payment:slot<0?null:receipt.redemptions[slot]}
}

export function batchLookup(form,child,server,wallet,connect){
 const panel=child(form,'details',null,'batchLookup')
 const title=child(panel,'summary','')
 const body=child(panel,'div',null)
 let revision=0
 return buy=>{
  const rev=++revision
  const receipt=receipts.find(r=>r.swap.buy===buy)
  const input=buy?'XLM':'VORB',output=buy?'VORB':'XLM'
  title.textContent='Pooled '+(buy?'buy':'sell')+' · Closed'
  body.replaceChildren()
  const qty=n=>amount(BigInt(n))
  child(body,'strong',qty(buy?receipt.swap.xlm:receipt.swap.tokens)+' '+input+' → '+qty(buy?receipt.swap.tokens:receipt.swap.xlm)+' '+output)
  child(body,'small','Four traders shared this swap. The coordinator saw each order. Public refunds can reveal sizes. The form above trades publicly.')
  const status=child(body,'small','')
  status.setAttribute('role','status')
  const button=child(body,'button','Verify settlement')
  const result=child(body,'div',null)
  const link=(root,label,url)=>{
   const a=child(root,'a',label+' ↗')
   a.href=url
   a.target='_blank'
   a.rel='noopener noreferrer'
  }
  if(!wallet)child(body,'button','Connect to check my payout').onclick=connect
  link(body,'View swap','https://stellar.expert/explorer/testnet/tx/'+receipt.swap.hash)
  let running=false
  button.onclick=async()=>{
   if(running)return
   running=true
   button.disabled=true
   result.replaceChildren()
   status.textContent='Checking Stellar and five proofs…'
   try{
    const {latestLedger,payment}=await settledBatch(server,receipt,wallet)
    if(rev!==revision)return
    status.textContent='4/4 paid · No balance due · Ledger '+latestLedger
    if(!wallet)return
    child(result,'small',wallet.slice(0,5)+'…'+wallet.slice(-5)+(payment?' received':' did not join this batch.'))
    if(payment){
     child(result,'strong',qty(payment.amount)+' '+output)
     child(result,'small','Refund · '+qty(payment.refund)+' '+input)
     link(result,'View my payout','https://stellar.expert/explorer/testnet/tx/'+payment.hash)
    }
   }catch{status.textContent='Could not verify this batch. Retry or check the swap on Stellar Expert.'}
   finally{running=false;button.disabled=false}
  }
 }
}
