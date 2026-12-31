import {Address,Networks,TransactionBuilder,scValToNative,Keypair} from '@stellar/stellar-sdk'
import {Buffer} from 'buffer'
import {verifyProof} from './verify-claims.mjs'
import {poolScopes,checkPoolSignals} from './pool-batch.mjs'

const check=ok=>{if(!ok)throw Error('Invalid trade receipt')}
const word=n=>BigInt('0x'+Buffer.from(n).toString('hex'))
function read(envelope,hash,executor,method,who){
 const tx=TransactionBuilder.fromXDR(envelope,Networks.TESTNET)
 check(tx.hash().toString('hex')===hash&&tx.operations.length===1&&tx.source===who)
 check(tx.signatures.some(sig=>Keypair.fromPublicKey(who).verify(tx.hash(),sig.signature())))
 const call=tx.operations[0].func.invokeContract()
 check(Address.fromScAddress(call.contractAddress()).toString()===executor&&call.functionName().toString()===method)
 return call.args().map(v=>scValToNative(v))
}

export async function verifyTrade(data,progress=async()=>{},ledgerNotes=null){
 const {swap,accounts,envelope,redemptions}=data
 const {trader:executor,buy,hash}=swap
 const terms={executor,buy,accounts,round:1n,deadline:BigInt(data.deadline),pool:'CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5',asset:'CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD'}
 const scope=await poolScopes(terms)
 const [proof,notes,input,output]=read(envelope,hash,executor,'execute',accounts[0])
 if(ledgerNotes)check(ledgerNotes.length===4&&notes.every((n,i)=>word(n)===word(ledgerNotes[i])))
 const orders=data.orders.map(h=>BigInt('0x'+h)),deposit=BigInt(data.deposit)
 const x=BigInt(swap.x)+(buy?-input:output),y=BigInt(swap.y)+(buy?output:-input)
 check(BigInt(swap.xlm)===(buy?input:output)&&BigInt(swap.tokens)===(buy?output:input))
 const signals=[...orders,...notes.map(word),input,output,...scope,deposit,...(buy?[x,y]:[y,x])]
 await checkPoolSignals(terms,{x,y,deposit,orders,now:BigInt(swap.time)},signals)
 verifyProof('pool',proof,signals)
 await progress()
 let paid=0n,returned=0n
 check(redemptions.length===4)
 for(const [i,r] of redemptions.entries()){
  const [slot,amount,refund,p]=read(r.envelope,r.hash,executor,'redeem',accounts[i])
  check(slot===i&&amount===BigInt(r.amount)&&refund===BigInt(r.refund))
  verifyProof('redeem',p,[word(notes[i]),scope[i],amount,refund])
  paid+=amount
  returned+=refund
  await progress()
 }
 check(paid===output&&returned+input===4n*deposit)
 return true
}
