import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {randomInt,randomBytes} from 'node:crypto'
import {runInThisContext} from 'node:vm'
import {bidScope} from '../web/bidder.mjs'
import {encodePacket} from './packet.mjs'
import assert from 'node:assert/strict'
const dir='privacy/target/',base=dir+'zk/'
const {sale,bidders}=JSON.parse(readFileSync(dir+(process.argv.includes('--escrow')?'escrow.json':process.argv.includes('--replacement')?'replacement.json':'auction.json')))
const path=dir+sale+'.bin'
assert(!existsSync(path),'Proof already exists')
const modules=existsSync('privacy/node_modules/snarkjs')?'privacy/node_modules':'node_modules'
const {zKey,groth16}=runInThisContext(readFileSync(modules+'/snarkjs/build/snarkjs.js','utf8')+'\nsnarkjs')
const key=new Uint8Array(readFileSync(base+'dev.zkey'))
const vk=await zKey.exportVerificationKey(key)
const scope=await Promise.all(bidders.map(async(a,i)=>(await bidScope(sale,i,a)).toString()))
const lots=bidders.map(()=>randomInt(51,101))
const nonce=bidders.map(()=>BigInt('0x'+randomBytes(31).toString('hex')).toString())
const {proof,publicSignals}=await groth16.fullProve({scope,lots,nonce},new Uint8Array(readFileSync(base+'batch_js/batch.wasm')),key)
assert(await groth16.verify(vk,publicSignals,proof))
assert.deepEqual(publicSignals.slice(4),['1000000000',...scope])
const packet=encodePacket({vk,proof,publicSignals})
assert(packet.subarray(0,960).equals(readFileSync('privacy/fixtures/batch.vk')))
writeFileSync(path,packet,{flag:'wx'})
console.log('Verified fresh proof and pinned key for',sale)
process.exit(0)
