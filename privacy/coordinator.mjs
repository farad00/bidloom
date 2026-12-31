import {bidScope} from '../web/bidder.mjs'
import {openSubmission,sealAllocation} from '../web/allocation.mjs'
import {readPrivateRound} from '../web/registration.mjs'
import {calculator} from '../web/recovery.mjs'
import {readFileSync} from 'node:fs'

// Only encrypted replies and the public settlement packet leave the coordinator.
export async function processSubmissions(api,{sale,prover},round,secret,files,prove){
 if(round.cancelled||round.notes.length||files.length!==2||!round.bids.every(Boolean))throw Error('Two registered bids required.')
 const contexts=round.bidders.map((account,slot)=>({sale,account,slot}))
 const scope=[],lots=[],nonce=[],keys=[]
 for(const ctx of contexts){
  const i=ctx.slot
  scope.push(await bidScope(sale,i,ctx.account))
  const bid=await openSubmission(api,ctx,round.bids[i],prover,secret,files[i])
  lots.push(bid.lots)
  nonce.push(bid.nonce)
  keys.push(bid.recipient)
 }
 const total=BigInt(lots[0]+lots[1])
 const first=BigInt(lots[0])*1000000000n/(total<100n?100n:total)
 const raised=(total<100n?total:100n)*10000000n
 const paid=[first,raised-first]
 const {signals,packet}=await prove('batch',{scope,lots,nonce})
 if(signals.length!==7||signals[4]!==raised||!scope.every((n,i)=>signals[5+i]===n&&signals[i]===BigInt('0x'+round.bids[i])))
  throw Error('Settlement differs from registered bids.')
 const replies=await Promise.all(contexts.map((c,i)=>sealAllocation(c,round.bids[i],keys[i],paid[i])))
 return {packet,replies}
}

export async function coordinate(server,deployment,secret,files){
 const {round,vault,locked}=await readPrivateRound(server,deployment)
 if(!vault.funded||locked<1000000000000000n||BigInt(Math.floor(Date.now()/1000))>=round.expiry)throw Error('Inactive or unfunded round.')
 const api=await calculator(readFileSync(new URL('../web/opening.wasm',import.meta.url)))
 const {prove}=await import('./claim-prover.mjs')
 return processSubmissions(api,deployment,round,secret,files,prove)
}
