import {Contract,nativeToScVal,xdr,scValToNative} from '@stellar/stellar-sdk'
import {Buffer} from 'buffer'
import {verifyProof} from './verify-claims.mjs'
import {readPrivateRound} from './registration.mjs'
import {amount} from './portfolio.mjs'

const pins={
 'snarkjs.min.js':'b93751e83e82b957cf43de3037cfe756035b899683fd168f15d8ce273ec6696c',
 'withdraw.wasm':'32c2c319f4911d517e07e30919b06e0647312947514e8cbe6ef58b42f950abc4',
 'withdraw.zkey':'0d4b9dc94ab4ef9fd0e9b8cb649a99c911d1f7dd1823460affbe1c7cefb0c269'
}
export async function assets(){
 return Promise.all(Object.entries(pins).map(async ([name,pin])=>{
  const res=await fetch('/prover/'+name,{credentials:'omit',redirect:'error'})
  if(!res.ok)throw Error('Local prover unavailable.')
  const bytes=new Uint8Array(await res.arrayBuffer())
  if(Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')!==pin)throw Error('Unexpected prover file.')
  return bytes
 }))
}

export function parseWithdrawal(text,max){
 if(!/^(0|[1-9]\d{0,8})(\.\d{1,7})?$/.test(text))throw Error('Enter VCLM with up to 7 decimal places.')
 const [n,f='']=text.split('.')
 const units=BigInt(n)*10000000n+BigInt(f.padEnd(7,'0'))
 if(units<=0n||units>max)throw Error('Choose a positive amount within your available balance.')
 return units
}

export function verifiedProof({proof,publicSignals}){
 const signals=publicSignals.map(BigInt)
 if(signals.length!==4)throw Error('Wrong circuit.')
 const word=n=>Buffer.from(BigInt(n).toString(16).padStart(64,'0'),'hex')
 const point=(...ns)=>Buffer.concat(ns.map(word))
 const g1=([x,y])=>point(x,y)
 const [x,y]=proof.pi_b
 const packet={a:g1(proof.pi_a),b:point(x[1],x[0],y[1],y[0]),c:g1(proof.pi_c)}
 verifyProof('withdraw',packet,signals)
 return {signals,packet}
}

export const workerBody=`
self.onmessage=async ({data:{inputs,wasm,key}})=>{
 try{
  const {proof,publicSignals}=await snarkjs.groth16.fullProve(inputs,wasm,key,undefined,undefined,{singleThread:true})
  self.postMessage({proof,publicSignals})
 }catch{self.postMessage(null)}
}`

async function proveLocal(kind,inputs){
 if(kind!=='withdraw')throw Error('Wrong circuit.')
 const [library,wasm,key]=await assets()
 const url=URL.createObjectURL(new Blob([library,'\n;',workerBody],{type:'text/javascript'}))
 let worker,timer
 try{
  worker=new Worker(url)
  const result=await new Promise((resolve,reject)=>{
   const fail=()=>reject(Error('Local proof failed. Reopen your allocation and retry.'))
   timer=setTimeout(fail,90000)
   worker.onerror=fail
   worker.onmessage=e=>e.data?resolve(e.data):fail()
   worker.postMessage({inputs,wasm,key},[wasm.buffer,key.buffer])
  })
  return verifiedProof(result)
 }finally{clearTimeout(timer);worker?.terminate();URL.revokeObjectURL(url)}
}

export function withdrawalCall(sale,slot,units,packet){
 const val=xdr.ScVal
 const proof=val.scvMap(['a','b','c'].map(k=>new xdr.ScMapEntry({key:val.scvSymbol(k),val:val.scvBytes(packet[k])})))
 return new Contract(sale).call('withdraw',nativeToScVal(slot,{type:'u32'}),nativeToScVal(units,{type:'u64'}),proof)
}

export function operationLabel(op){
 const call=op.body().invokeHostFunctionOp().hostFunction().invokeContract()
 switch(call.functionName().toString()){
 case 'withdraw':return 'Withdraw '+amount(scValToNative(call.args()[1]))+' VCLM to this wallet. The amount and wallet will be public'
 case 'refund':return 'Return your 100 test XLM bond'
 case 'register_bid':return 'Lock a refundable 100 test XLM bond'
 default:throw Error('Unexpected invitation operation.')
 }
}

export async function withdraw({api,ctx,backup,password,units,server,deployment,send,note,active}){
 const read=()=>readPrivateRound(server,deployment)
 const {round,vault}=await read()
 const i=ctx.slot
 if(ctx.sale!==deployment.sale||round.notes.length!==2||round.bidders[i]!==ctx.account)throw Error('Check your invitation.')
 note('Generating and verifying your proof on this device…')
 const {packet}=await api.withdrawal(ctx,backup,password,round,vault,units,proveLocal)
 const fresh=await read()
 if(!active()||fresh.round.cancelled||fresh.round.notes[i]!==round.notes[i]||fresh.vault.withdrawn[i]!==vault.withdrawn[i]||fresh.locked<units)
  throw Error('Allocation changed or cleared. Refresh before signing.')
 await send(withdrawalCall(ctx.sale,i,units,packet))
}
