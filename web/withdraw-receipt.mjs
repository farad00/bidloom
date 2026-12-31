import {Address,Networks,TransactionBuilder,scValToNative} from '@stellar/stellar-sdk'
import {amount} from './portfolio.mjs'

export function confirmedWithdrawal(result,hash,{sale,account,slot}){
 if(result?.status!=='SUCCESS')return null
 try{
  const tx=TransactionBuilder.fromXDR(result.envelopeXdr,Networks.TESTNET)
  if(tx.hash().toString('hex')!==hash||tx.source!==account||tx.operations.length!==1)return null
  const op=tx.operations[0]
  if(op.source||op.type!=='invokeHostFunction')return null
  const call=op.func.invokeContract()
  if(call.functionName().toString()!=='withdraw'||Address.fromScAddress(call.contractAddress()).toString()!==sale||
     scValToNative(call.args()[0])!==slot)return null
  const units=scValToNative(call.args()[1])
  return units>0n?{hash,units,ledger:result.ledger}:null
 }catch{return null}
}

// Only carry a verified balance across the app's own post-signature redraw.
const unlocked=new Map()
export function carryBalance(hash,{tokens,expiresAt,active}){
 const left=expiresAt-Date.now()
 if(!active()||left<=0)return
 unlocked.set(hash,{tokens,expiresAt})
 setTimeout(()=>unlocked.delete(hash),left)
}

export function showWithdrawal(card,child,{receipt,total,sale,account}){
 card.replaceChildren()
 card.classList.add('withdrawReceipt')
 card.setAttribute('role','status')
 child(card,'strong',receipt?'Withdrawal confirmed':'Total withdrawn','receiptTitle')
 child(card,'b',amount(receipt?.units??total))
 child(card,'span','VCLM')
 child(card,'small','To '+account.slice(0,6)+'...'+account.slice(-6)+' on Stellar Testnet')
 const link=child(card,'a',receipt?'View transaction on Stellar Expert ↗':'View contract on Stellar Expert ↗')
 link.href='https://stellar.expert/explorer/testnet/'+(receipt?'tx/'+receipt.hash:'contract/'+sale)
 link.target='_blank'
 link.rel='noopener noreferrer'
 const line=child(card,'div',null,'receiptBalance')
 const locked=()=>{line.textContent='Check your allocation to see the remaining balance.'}
 locked()
 const value=unlocked.get(receipt?.hash)
 if(!value||value.tokens<total||total<receipt.units)return
 unlocked.delete(receipt.hash)
 const left=value.expiresAt-Date.now()
 if(left<=0)return
 line.replaceChildren()
 child(line,'span','Remaining')
 child(line,'strong',amount(value.tokens-total)+' VCLM')
 const hide=child(line,'button','Hide')
 function clear(){
  clearTimeout(timer)
  line.style.visibility=''
  document.removeEventListener('visibilitychange',sync)
  window.removeEventListener('pagehide',clear)
  locked()
 }
 function sync(){
  if(!line.isConnected||Date.now()>=value.expiresAt)return clear()
  line.style.visibility=document.hidden?'hidden':''
 }
 const timer=setTimeout(clear,left)
 hide.onclick=clear
 document.addEventListener('visibilitychange',sync)
 window.addEventListener('pagehide',clear)
 sync()
}
