import {rpc,Networks,TransactionBuilder} from '@stellar/stellar-sdk'
import orbit from './web/orbit.json' with {type:'json'}
import {writeFileSync} from 'node:fs'
const s=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:18000})
try{
 const envelope={}
 for(const step of ['seal','reveal']){
  await Promise.all(orbit.receipts.filter(r=>r.label.startsWith(step+' ')).map(async r=>{
   let t;for(let i=0;i<4;i++){try{t=await s.getTransaction(r.hash);break}catch(e){if(i===3)throw e}}
   if(t.status!=='SUCCESS'||r.ledger!==t.ledger)throw Error('No verified receipt for '+r.label)
   const tx=TransactionBuilder.fromXDR(t.envelopeXdr,Networks.TESTNET)
   if(tx.hash().toString('hex')!==r.hash)throw Error('Unexpected transaction')
   envelope[r.hash]=t.envelopeXdr.toXDR('base64')
   console.log(r.label,t.ledger,tx.operations[0].func.invokeContract().args().length)
  }))
 }
 if(Object.keys(envelope).length===4)writeFileSync('web/auction-evidence.json',JSON.stringify(envelope,null,2)+'\n')
}catch(e){console.error(e.message.slice(0,150));process.exitCode=1}

