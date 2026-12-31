import {readFileSync,writeFileSync} from 'node:fs'
import {runInThisContext} from 'node:vm'
import {hash} from '@stellar/stellar-sdk'
import {poolScopes,checkPoolSignals} from '../web/pool-batch.mjs'
import {quote} from '../web/math.mjs'
import {encodePacket} from './packet.mjs'
import assert from 'node:assert/strict'
const {groth16,zKey}=runInThisContext(readFileSync('node_modules/snarkjs/build/snarkjs.js','utf8')+'\nsnarkjs')
const dir='privacy/target/zk/'
const bytes=p=>new Uint8Array(readFileSync(dir+p))
async function prove(name,args,n){
 const key=bytes(name+'.zkey'),vk=await zKey.exportVerificationKey(key)
 const {proof,publicSignals}=await groth16.fullProve(args,bytes(name+'_js/'+name+'.wasm'),key)
 assert(await groth16.verify(vk,publicSignals,proof))
 const packet=encodePacket({vk,proof,publicSignals},n)
 const offset=512+n*64
 assert(packet.subarray(0,offset).equals(readFileSync('privacy/fixtures/'+name+'.vk')))
 return {signals:publicSignals.map(BigInt),raw:packet.subarray(offset)}
}
function proof(raw){return {a:raw.subarray(0,64),b:raw.subarray(64,192),c:raw.subarray(192,256)}}
const word=n=>Buffer.from(n.toString(16).padStart(64,'0'),'hex')
export async function makeProofs(terms,{x,y},nonce){
 const {buy}=terms
 const scope=await poolScopes(terms)
 const unit=buy?500000n:500000000000n
 const size=terms.sizes?.map(BigInt)??[1n,2n,3n,4n].map(n=>n*unit)
 const total=size.reduce((a,b)=>a+b,0n)
 const deposit=4n*unit
 const expected=quote(buy?x:y,buy?y:x,total)
 const minimum=terms.minimum?.map(BigInt)??size.map(n=>expected*n*995n/(total*1000n))
 assert(minimum.every(n=>n>0n))
 const p=await prove('pool',{scope,size,deposit,nonce,minimum,x:buy?x:y,y:buy?y:x},17)
 const orders=p.signals.slice(0,4)
 const {input,output,notes}=await checkPoolSignals(terms,{x,y,now:terms.executionTime??BigInt(Math.floor(Date.now()/1000)),deposit,orders},p.signals)
 const claims=[]
 let prefix=0n
 for(let i=0;i<4;i++){
  const amount=(prefix+size[i])*output/input-prefix*output/input
  prefix+=size[i]
  const refund=deposit-size[i]
  const r=await prove('redeem',{scope:scope[i],amount,refund,nonce:nonce[i]},4)
  assert.equal(r.signals[0],notes[i])
  claims.push({slot:i,amount,refund,proof:proof(r.raw)})
 }
 return {orders:orders.map(word),minimum:minimum.map(String),exec:{input,output,notes:notes.map(word),proof:proof(p.raw)},claims}
}
