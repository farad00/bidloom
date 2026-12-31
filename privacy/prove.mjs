import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {runInThisContext} from 'node:vm'
import {verifyBids} from '../web/evidence.mjs'
import orbit from '../web/orbit.json' with {type:'json'}
// Use the packaged standalone distribution with in-memory files.
const modules=existsSync('privacy/node_modules/snarkjs')?'privacy/node_modules':'node_modules'
const snark=runInThisContext(readFileSync(modules+'/snarkjs/build/snarkjs.js','utf8')+'\nsnarkjs')
const {powersOfTau:tau,zKey,groth16,curves}=snark
const base='privacy/target/zk/'
if(['dev.zkey','receipt.json','proof.bin'].some(name=>existsSync(base+name))){
 throw Error('Existing proof artifacts found. Use a separate clean workspace for a new setup. Preserve the pinned development key.')
}
const file=()=>({type:'mem'})
const entropy=()=>randomBytes(64).toString('hex')
const curve=await curves.getCurveFromName('bn128',{singleThread:true})
const a=file(),b=file(),c=file(),d=file(),key=file()
console.log('Local development setup')
await tau.newAccumulator(curve,11,a)
console.log('Adding local development contribution')
await tau.contribute(a,b,'development',entropy())
console.log('Preparing phase two')
await tau.preparePhase2(b,c)
console.log('Compiling local proving key')
await zKey.newZKey(new Uint8Array(readFileSync(base+'batch.r1cs')),c,d)
await zKey.contribute(d,key,'development',entropy())
const vk=await zKey.exportVerificationKey(key)
console.log('Checking archived receipts and generating one proof')
const records=await verifyBids()
const scope=records.map(({account},i)=>BigInt('0x'+createHash('sha256').update(['VEIL_BATCH_V1','TESTNET',orbit.sale,i,account].join('|')).digest('hex').slice(0,62)).toString())
const lots=records.map(r=>r.lots)
const nonce=lots.map(()=>BigInt('0x'+randomBytes(31).toString('hex')).toString())
const {proof,publicSignals}=await groth16.fullProve({scope,lots,nonce},new Uint8Array(readFileSync(base+'batch_js/batch.wasm')),key)
if(!await groth16.verify(vk,publicSignals,proof))throw Error('Invalid proof')
if(publicSignals.slice(5).join()!==scope.join()||publicSignals[4]!=='1000000000')throw Error('Wrong public values')
console.log('Verified settlement for two archived Testnet bids')
writeFileSync(base+'dev.zkey',key.data,{flag:'wx'})
writeFileSync(base+'receipt.json',JSON.stringify({vk,publicSignals,proof},null,2),{flag:'wx'})
process.exit(0)
