import {rpc,Networks,scValToNative,Address,TransactionBuilder} from '@stellar/stellar-sdk'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import './web/factory.js'
import {quote,unit,format} from './web/math.mjs'
let x=200n*unit,y=900000000n*unit
const sale='CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5'
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:15000})
const rows=readFileSync('orbit-receipts.jsonl','utf8').trim().split('\n').map(line=>JSON.parse(line))
const start=rows.findIndex(x=>x.action==='cancel original')
assert(start>=0)
const sent=rows.slice(start).filter(x=>x.action==='sending')
const receipts=[]
try{
 assert.equal((await server.getNetwork()).passphrase,Networks.TESTNET)
 for(const {label,hash} of sent){
  const r=await server.getTransaction(hash)
  assert.equal(r.status,'SUCCESS',label+' '+r.status)
  const tx=TransactionBuilder.fromXDR(r.envelopeXdr,Networks.TESTNET)
  assert.equal(tx.hash().toString('hex'),hash)
  const invocation=tx.operations[0].func.invokeContract()
  const method=invocation.functionName().toString()
  const [kind,index]=label.split(' ')
  assert.equal(method,['buy','sell'].includes(kind)?'swap':kind)
  assert.equal(Address.fromScAddress(invocation.contractAddress()).toString(),kind==='launch'?globalThis.VEIL_FACTORY:sale)
  const accounts=rows.filter(x=>x.action==='accounts').at(-1).ids
  assert.equal(tx.source,accounts[Number(index||0)])
  if(method==='swap')assert.equal(scValToNative(invocation.args()[1]),kind==='buy')
  if(label==='launch')assert.equal(scValToNative(r.returnValue),sale)
  console.log(label,r.ledger)
  const receipt={label,hash,ledger:r.ledger}
  if(method==='swap'){
   const buy=kind==='buy'
   const n=scValToNative(invocation.args()[2])
   const output=scValToNative(r.returnValue)
   assert.equal(n,buy?unit:1000000n*unit)
   assert.equal(output,buy?quote(x,y,n):quote(y,x,n))
   const k=x*y
   x+=buy?n:-output
   y+=buy?-output:n
   assert(x*y>=k)
   receipt.input=format(n)+(buy?' XLM':' VORB')
   receipt.output=format(output)+(buy?' VORB':' XLM')
   console.log(receipt.input,receipt.output)
  }
  receipts.push(receipt)
 }
 assert(receipts.length>=JSON.parse(readFileSync('web/orbit.json','utf8')).receipts.length)
 writeFileSync('web/orbit.json',JSON.stringify({sale,receipts},null,2)+'\n')
}catch(e){console.error(e.message.slice(0,170));process.exitCode=1}
