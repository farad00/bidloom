import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {runInThisContext} from 'node:vm'
import {encodePacket} from './packet.mjs'
import assert from 'node:assert/strict'
const dir='privacy/target/zk/'
const modules=existsSync('privacy/node_modules/snarkjs')?'privacy/node_modules':'node_modules'
const {powersOfTau:tau,zKey,groth16,curves}=runInThisContext(readFileSync(modules+'/snarkjs/build/snarkjs.js','utf8')+'\nsnarkjs')
const bytes=path=>new Uint8Array(readFileSync(dir+path))
const keyPath=dir+'withdraw.zkey'
const pin='privacy/fixtures/withdraw.vk'
export async function prove(name,inputs){
 const n=name==='withdraw'?4:7
 assert(['withdraw','batch'].includes(name))
 const key=bytes(n===4?'withdraw.zkey':'dev.zkey')
 const vk=await zKey.exportVerificationKey(key)
 const {proof,publicSignals}=await groth16.fullProve(inputs,bytes(name+'_js/'+name+'.wasm'),key)
 assert(await groth16.verify(vk,publicSignals,proof))
 const packet=encodePacket({vk,proof,publicSignals},n)
 assert(packet.subarray(0,n===4?768:960).equals(readFileSync(n===4?pin:'privacy/fixtures/batch.vk')))
 return {packet,signals:publicSignals.map(BigInt)}
}
if(process.argv[2]==='--new-withdraw-setup'){
 assert(!existsSync(keyPath)&&!existsSync(pin),'Refusing to replace withdrawal key')
 const curve=await curves.getCurveFromName('bn128',{singleThread:true})
 const [a,b,c,d,key]=Array.from({length:5},()=>({type:'mem'}))
 const entropy=()=>randomBytes(64).toString('hex')
 await tau.newAccumulator(curve,10,a)
 await tau.contribute(a,b,'local development',entropy())
 await tau.preparePhase2(b,c)
 await zKey.newZKey(bytes('withdraw.r1cs'),c,d)
 await zKey.contribute(d,key,'local development',entropy())
 const vk=await zKey.exportVerificationKey(key)
 const {proof,publicSignals}=await groth16.fullProve({scope:1,nonce:2,paid:10,prior:0,amount:1},bytes('withdraw_js/withdraw.wasm'),key)
 assert(await groth16.verify(vk,publicSignals,proof))
 const packet=encodePacket({vk,proof,publicSignals},4)
 writeFileSync(keyPath,key.data,{flag:'wx'})
 writeFileSync(pin,packet.subarray(0,768),{flag:'wx'})
 console.log('Development withdrawal key generated and checked')
 process.exit(0)
}
