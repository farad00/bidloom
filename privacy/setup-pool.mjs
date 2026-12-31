import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {runInThisContext} from 'node:vm'
import {encodePacket} from './packet.mjs'
import assert from 'node:assert/strict'
const {powersOfTau:tau,zKey,groth16,curves}=runInThisContext(readFileSync('node_modules/snarkjs/build/snarkjs.js','utf8')+'\nsnarkjs')
const dir='privacy/target/zk/'
const bytes=file=>new Uint8Array(readFileSync(dir+file))
const entropy=()=>randomBytes(64).toString('hex')
const mem=()=>({type:'mem'})
for(const [name,power,n] of [['redeem',10,4],['pool',13,17]]){
 const target=dir+name+'.zkey',pin='privacy/fixtures/'+name+'.vk'
 if(existsSync(target)&&existsSync(pin))continue
 assert(!existsSync(target)&&!existsSync(pin))
 const curve=await curves.getCurveFromName('bn128',{singleThread:true})
 const [a,b,c,d,key]=Array.from({length:5},mem)
 console.log('Preparing local Testnet development parameters',name)
 await tau.newAccumulator(curve,power,a)
 await tau.contribute(a,b,'local development',entropy())
 await tau.preparePhase2(b,c)
 await zKey.newZKey(bytes(name+'.r1cs'),c,d)
 await zKey.contribute(d,key,'local development',entropy())
 const vk=await zKey.exportVerificationKey(key)
 const input=name==='pool'?{scope:[1,2,3,4],nonce:[5,6,7,8],size:[100,120,130,150],minimum:[1,1,1,1],deposit:200,x:10000,y:10000}:{scope:1,nonce:5,amount:95,refund:100}
 const {proof,publicSignals}=await groth16.fullProve(input,bytes(name+'_js/'+name+'.wasm'),key)
 assert(await groth16.verify(vk,publicSignals,proof))
 const packet=encodePacket({vk,proof,publicSignals},n)
 writeFileSync(target,key.data,{flag:'wx'})
 writeFileSync(pin,packet.subarray(0,512+64*n),{flag:'wx'})
 writeFileSync(dir+name+'.bin',packet)
 console.log(name,'proof verified')
}
process.exit(0)
