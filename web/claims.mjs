import claims from '../privacy/fixtures/testnet-claims.json' with {type:'json'}
import {Asset,Contract,Address,Networks,scValToNative,TransactionBuilder} from '@stellar/stellar-sdk'
import {ledgerRead} from './ledger.mjs'


export const claimsHash='2c9429f2f33f239a04f3cb2140b23b0d87ddbae2a1212b977ec54043c6245ca9'
export const tokenHash='86b49a87e24b4457e605971bcaef780c6d70bd7c6ffb2f5748fd43d94e123d21'
const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
const fmt=n=>(Number(n)/1e7).toLocaleString('en-US',{maximumFractionDigits:7})

export function claimCall(data,name,method,source){
 const receipt=data.receipts[name]
 const tx=TransactionBuilder.fromXDR(receipt.envelope,Networks.TESTNET)
 const call=tx.operations[0].func.invokeContract()
 if(data.sale!==claims.sale||hex(tx.hash())!==receipt.hash||receipt.hash!==claims.receipts[name]?.hash||tx.operations.length!==1||
    call.functionName().toString()!==method||Address.fromScAddress(call.contractAddress()).toString()!==data.sale||
    (source&&tx.source!==(Array.isArray(source)?source[scValToNative(call.args()[0])]:source)))throw Error('Invalid '+(method==='withdraw'?'withdrawal':method)+' receipt')
 return call.args().map(x=>scValToNative(x))
}

export function withdrawals(data){
 return Object.keys(data.receipts).filter(k=>k.startsWith('withdraw')).sort().map((name,i)=>{
  const [slot,amount,proof]=claimCall(data,name,'withdraw',claims.bidders)
  if(name!=='withdraw'+i||![0,1].includes(slot)||amount<=0n||data.bidders[slot]!==claims.bidders[slot])
   throw Error('Invalid withdrawal receipt')

  return {name,slot,amount,proof}
 })
}

export function claimsTotals(data=claims){
 const totals=[0n,0n]
 for(const {slot,amount} of withdrawals(data))totals[slot]+=amount
 return totals
}
export async function allocationSnapshot(server){
 const [network,{entries}]=await Promise.all([server.getNetwork(),server.getLedgerEntries(
  new Contract(claims.sale).getFootprint(),new Contract(claims.token).getFootprint())])
 const instance=id=>entries.find(e=>Address.fromScAddress(e.val.contractData().contract()).toString()===id).val.contractData().val().instance()
 if(network.passphrase!==Networks.TESTNET||
    hex(instance(claims.sale).executable().wasmHash())!==claimsHash||
    hex(instance(claims.token).executable().wasmHash())!==tokenHash)throw Error('Unexpected network or contract')
 const [,first,second,raised]=claimCall(claims,'settle','settle')
 const bids=claims.bidders.map((id,i)=>claimCall(claims,'bid'+i,'register_bid',id)[1])
 const storage=instance(claims.sale).storage()
 const get=i=>scValToNative(storage.find(p=>p.key().u32()===i).val())
 const round=get(0),bond=get(1),vault=get(2)
 const totals=claimsTotals()
 const remaining=await ledgerRead(server,new Contract(claims.token),'holding',new Address(claims.sale).toScVal())
 if(bond.asset!==Asset.native().contractId(Networks.TESTNET)||bond.amount!==1000000000n||round.raised!==raised||
    round.cancelled||round.notes.length!==2||!vault.funded||!vault.reclaimed||vault.token!==claims.token||
    ![0,1].every(i=>hex(round.bids[i])===hex(bids[i])&&hex(round.notes[i])===hex([first,second][i])&&
     bond.returned[i]&&round.bidders[i]===claims.bidders[i]&&vault.withdrawn[i]>=totals[i])||
    remaining+vault.withdrawn[0]+vault.withdrawn[1]!==round.raised*1000000n)throw Error('Refresh the withdrawal receipts')
 return {remaining,total:vault.withdrawn[0]+vault.withdrawn[1],
  round:{...round,bids:round.bids.map(hex),notes:round.notes.map(hex)},vault,
  current:vault.withdrawn.every((n,i)=>n===totals[i])}
}
export async function liveClaims(server){
 const {remaining,total,current}=await allocationSnapshot(server)
 if(!current)throw Error('Refresh the withdrawal receipts')
 return {remaining,total}
}
export async function claimsPanel(root,child,server){
 const panel=child(root,'section',null,'volumePanel proofLinks proofIntro')
 child(panel,'small','VCLM  /  STELLAR TESTNET')
 child(panel,'h3','Auction withdrawals')
 child(panel,'p','Check the settlement and two withdrawals against sealed allocations. The first bidder funded the reserve.')
 const badge=child(panel,'strong','Checking reserve…')
 const labels={settle:'Settlement',refund0:'First bond returned',refund1:'Second bond returned',reclaim:'Unused inventory recovered',withdraw0:'First withdrawal',withdraw1:'Second withdrawal',withdraw2:'Third withdrawal',transfer:'Token transfer'}
 const controls=child(panel,'div',null,'verifyControls')
 const button=child(controls,'button','Verify proofs')
 button.type='button'
 const status=child(controls,'span','3 proofs ready')
 status.setAttribute('role','status')
 const amounts=new Map(withdrawals(claims).map(w=>[w.name,w.amount]))
 button.onclick=async()=>{
  button.disabled=true
  status.className=''
  status.textContent='Loading verifier...'
  let count=0
  try{
   const {verifyClaims}=await import('./verify-claims.mjs')
   await verifyClaims(claims,async name=>{
    status.textContent=labels[name]+' verified'
    count++
    await new Promise(resolve=>setTimeout(resolve,30))
   })
   status.textContent=count+' proofs verified on this device. Settlement and '+(count-1)+' withdrawals match.'
   status.className='matched'
  }catch{
   status.textContent='Verification incomplete. Reload and check the transaction links.'
   status.className='failed'
  }finally{button.disabled=false}
 }
 const receipts=child(panel,'details',null,'proofReceipts')
 child(receipts,'summary','Settlement and withdrawal receipts')
 child(receipts,'a','Open VCLM allocations').href='#private'
 for(const [name,label] of Object.entries(labels)){
  const r=claims.receipts[name]
  if(!r)continue
  const link=child(receipts,'a',null)
  link.href='https://stellar.expert/explorer/testnet/tx/'+r.hash
  link.target='_blank'
  link.rel='noopener noreferrer'
  child(link,'span',amounts.has(name)?label+' · '+fmt(amounts.get(name))+' VCLM':label)
  child(link,'span','Ledger '+r.ledger+' ↗')
 }
 try{
  const {total,remaining}=await liveClaims(server)
  badge.textContent=fmt(total)+' VCLM withdrawn · '+fmt(remaining)+' VCLM in reserve'
  badge.className='matched'
 }catch{badge.textContent='Archived receipts · Live balance unconfirmed'}
}
