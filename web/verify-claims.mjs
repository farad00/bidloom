import {bn254} from '@noble/curves/bn254.js'
import {Buffer} from 'buffer'
import keys from './verification-keys.json' with {type:'json'}
import {bidScope} from './bidder.mjs'
import {claimCall,withdrawals} from './claims.mjs'

const {G1,G2,fields:{Fp12,Fr}}=bn254
function scalar(bytes){
 if(bytes.length!==32)throw Error('Expected a 32-byte field element')
 return BigInt('0x'+Buffer.from(bytes).toString('hex'))
}

// Soroban stores each Fp2 coordinate in imaginary, real order.
function point(bytes){
 if(![64,128].includes(bytes.length))throw Error('Invalid point length')
 const word=i=>scalar(bytes.subarray(i*32,i*32+32))
 const pair=i=>({c1:word(i),c0:word(i+1)})
 const p=bytes.length===64?G1.Point.fromAffine({x:word(0),y:word(1)}):G2.Point.fromAffine({x:pair(0),y:pair(2)})
 p.assertValidity()
 if(p.is0())throw Error('Unexpected identity point')
 return p
}

export function verifyProof(kind,{a,b,c},inputs){
 const vk=Buffer.from(keys[kind],'hex')
 if(vk.length!==448+64*(inputs.length+1)||inputs.some(n=>!Fr.isValid(n)))throw Error('Invalid public inputs')
 const at=(i,len=64)=>point(vk.subarray(i,i+len))
 let sum=at(448)
 inputs.forEach((n,i)=>{if(n!==0n)sum=sum.add(at(512+i*64).multiply(n))})
 const product=bn254.pairingBatch([
  {g1:point(a).negate(),g2:point(b)},
  {g1:at(0),g2:at(64,128)},
  {g1:sum,g2:at(192,128)},
  {g1:point(c),g2:at(320,128)}
 ])
 if(!Fp12.eql(product,Fp12.ONE))throw Error('Proof did not verify')
}

export async function verifyClaims(data,progress=()=>{}){
 const scopes=await Promise.all(data.bidders.map((id,i)=>bidScope(data.sale,i,id)))
 const bids=data.bidders.map((id,i)=>{
  const [slot,bid]=claimCall(data,'bid'+i,'register_bid',id)
  if(slot!==i)throw Error('Incorrect bidder slot')
  return scalar(bid)
 })
 const [proof,first,second,total]=claimCall(data,'settle','settle')
 const notes=[scalar(first),scalar(second)]
 verifyProof('batch',proof,[...bids,...notes,total,...scopes])
 await progress('settle')
 const prior=[0n,0n]
 for(const {name,slot,amount,proof} of withdrawals(data)){
  verifyProof('withdraw',proof,[notes[slot],scopes[slot],prior[slot],amount])
  prior[slot]+=amount
  await progress(name)
 }
 return prior
}
