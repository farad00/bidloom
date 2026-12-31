import {readFileSync,writeFileSync} from 'node:fs'
import {runInThisContext} from 'node:vm'
import {StrKey} from '@stellar/stellar-sdk'
import {poolScopes,checkPoolSignals} from '../web/pool-batch.mjs'
import {quote} from '../web/math.mjs'
import {encodePacket} from './packet.mjs'
import assert from 'node:assert/strict'
const {groth16,zKey}=runInThisContext(readFileSync('node_modules/snarkjs/build/snarkjs.js','utf8')+'\nsnarkjs')
const dir='privacy/target/zk/'
const bytes=p=>new Uint8Array(readFileSync(dir+p))
const accounts=[1,2,3,4].map(i=>StrKey.encodeEd25519PublicKey(Buffer.alloc(32,i)))
const terms={executor:StrKey.encodeContract(Buffer.alloc(32,6)),pool:'CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5',asset:'CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD',deadline:200n,round:1n,accounts}
async function prove(name,args,n){
 const key=bytes(name+'.zkey'),vk=await zKey.exportVerificationKey(key)
 const {proof,publicSignals}=await groth16.fullProve(args,bytes(name+'_js/'+name+'.wasm'),key)
 assert(await groth16.verify(vk,publicSignals,proof))
 const packet=encodePacket({vk,proof,publicSignals},n)
 const offset=512+n*64
 assert(packet.subarray(0,offset).equals(readFileSync('privacy/fixtures/'+name+'.vk')))
 return {signals:publicSignals.map(BigInt),raw:packet.subarray(offset)}
}
const x=2000000000n,y=10000000000000000n-quote(1000000000n,10000000000000000n,1000000000n)
for(const buy of [true,false]){
 const scope=await poolScopes({...terms,buy})
 const unit=buy?10000000n:1000000000000n
 const size=[1n,2n,3n,4n].map(n=>n*unit)
 const deposit=4n*unit,nonce=[10,11,12,13]
 const p=await prove('pool',{scope,size,deposit,nonce,minimum:[1,1,1,1],x:buy?x:y,y:buy?y:x},17)
 const {input,output,notes}=await checkPoolSignals({...terms,buy},{x,y,now:100n,deposit,orders:p.signals.slice(0,4)},p.signals)
 const parts=[p.raw]
 let prefix=0n
 for(let i=0;i<4;i++){
  const amount=(prefix+size[i])*output/input-prefix*output/input
  prefix+=size[i]
  const r=await prove('redeem',{scope:scope[i],amount,refund:deposit-size[i],nonce:nonce[i]},4)
  assert.equal(r.signals[0],notes[i])
  parts.push(r.raw)
 }
 writeFileSync(dir+(buy?'buy':'sell')+'-test.bin',Buffer.concat(parts))
 console.log(buy?'Buy':'Sell','batch and four redemption proofs verified')
}
process.exit(0)
