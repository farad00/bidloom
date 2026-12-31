import {rpc} from '@stellar/stellar-sdk'
import {decodeSwap} from './web/history.mjs'
import orbit from './web/orbit.json' with {type:'json'}
import {writeFileSync} from 'node:fs'
const asset='CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD'
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:20000})
try{
 const hashes=[...orbit.receipts.filter(r=>['buy','sell'].includes(r.label)).map(r=>r.hash),'5df462386dd5040662ed04d3331efc4bde4dd18ea5d5a7b64c4317ab23cc55cd']
 const trades=await Promise.all(hashes.map(async hash=>{
  const result=await server.getTransaction(hash)
  const t=decodeSwap(result,orbit.sale,asset,hash)
  console.log(t.ledger,t.price)
  return t
 }))
 writeFileSync('web/verified.json',JSON.stringify({id:orbit.sale,asset,trades},(_,v)=>typeof v==='bigint'?String(v):v,2)+'\n')
}catch(e){console.log(e.message.slice(0,200));process.exitCode=1}
