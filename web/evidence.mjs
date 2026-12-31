import {Address,Networks,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk'
import evidence from './auction-evidence.json' with {type:'json'}
import orbit from './orbit.json' with {type:'json'}
import {commitment} from './math.mjs'
const encode=id=>new Address(id).toScVal().toXDR()
export async function verifyBids(envelopes=evidence){
 function read(method,i){
  const {hash,ledger}=orbit.receipts.find(r=>r.label===method+' '+i)
  const tx=TransactionBuilder.fromXDR(envelopes[hash],Networks.TESTNET)
  const op=tx.operations[0],invocation=op.func.invokeContract()
  const args=invocation.args().map(v=>scValToNative(v))
  if(tx.hash().toString('hex')!==hash||tx.operations.length!==1||tx.source!==args[0]||
    invocation.functionName().toString()!==method||Address.fromScAddress(invocation.contractAddress()).toString()!==orbit.sale||
    args.length!==(method==='seal'?2:3))throw Error('Receipt mismatch')
  return {args,ledger,hash}
 }
 const records=await Promise.all([0,1].map(async index=>{
  const seal=read('seal',index),reveal=read('reveal',index)
  const [account,original]=seal.args
  const [owner,lots,salt]=reveal.args
  const check=await commitment(encode(orbit.sale),encode(owner),lots,salt)
  if(owner!==account||seal.ledger>=reveal.ledger||original.length!==32||!check.every((v,i)=>v===original[i]))throw Error('Reveal mismatch')
  return {account,lots,seal:seal.hash,reveal:reveal.hash,commitment:original.toString('hex')}
 }))
 if(records[0].account===records[1].account)throw Error('Duplicate bidder')
 return records
}
export function evidencePanel(parent,child){
 const panel=child(parent,'section',null,'bidEvidence')
 const title=child(panel,'div',null,'evidenceTitle')
 child(title,'h3','Sealed auction')
 const check=child(title,'button','Verify sealed bids')
 child(panel,'p','Each bidder locked 100 test XLM. The wallet and deposit were public. The lot count stayed hidden until reveal.')
 const result=child(panel,'div',null,'evidenceResult')
 result.setAttribute('aria-live','polite')
 check.onclick=async()=>{
  check.disabled=true
  result.replaceChildren()
  try{
   const records=await verifyBids()
   child(result,'strong','Both reveals match the original commitments.')
   for(const record of records){
    const row=child(result,'div',null,'evidenceRow')
    child(row,'span',record.account.slice(0,5)+'...'+record.account.slice(-5))
    child(row,'b',record.lots+' lots')
    for(const [label,hash] of [['Seal',record.seal],['Reveal',record.reveal]]){
     const a=child(row,'a',label+' \u2197')
     a.href='https://stellar.expert/explorer/testnet/tx/'+hash
     a.rel='noopener noreferrer';a.target='_blank'
    }
   }
   child(result,'small','Checked locally using archived Testnet transactions. Open each receipt to check inclusion on Stellar.')
  }catch{child(result,'p','Unable to verify both commitments. Check the launch receipts below.')}
  finally{check.disabled=false}
 }
}
