import test from 'node:test'
import assert from 'node:assert/strict'
import {request} from 'node:http'
import {once} from 'node:events'
import {preview} from '../preview-local.mjs'
import {invitation} from '../web/invitation.mjs'
import {validEnvelope} from '../preview-delivery.mjs'
import {deliveryKeys,sealAllocation} from '../web/allocation.mjs'
import {createHash} from 'node:crypto'
test('local preview serves pinned proving assets and isolates delivery',async t=>{
 preview.listen(0,'127.0.0.1')
 await once(preview,'listening')
 t.after(()=>preview.close())
 const get=(path,headers={})=>new Promise((resolve,reject)=>{
  request({host:'127.0.0.1',port:preview.address().port,path,headers:{host:'localhost:4193',...headers}},res=>{
   const parts=[]
   res.on('data',p=>parts.push(p))
   res.on('end',()=>resolve({code:res.statusCode,body:Buffer.concat(parts)}))
  }).on('error',reject).end()
 })
 const source=(await get('/withdraw.mjs')).body.toString()
 for(const name of ['snarkjs.min.js','withdraw.wasm','withdraw.zkey']){
  const {body,code}=await get('/prover/'+name)
  assert.equal(code,200)
  assert(source.includes(createHash('sha256').update(body).digest('hex')))
 }
 const url='/delivery/'+invitation.sale
 assert.equal((await get(url+'/status')).code,403)
 const headers={'Sec-Fetch-Site':'same-origin','X-Veil':'1'}
 const result=await get(url+'/status',headers)
 assert.equal(result.code,200)
 assert.deepEqual(Object.keys(JSON.parse(result.body)).sort(),['ready','received'])
 assert.equal((await get(url+'/status',{...headers,Host:'example.org'})).code,403)
 assert.equal((await get('/privacy/target/invited-v2.settlement.json')).code,404)
 assert.equal((await get('/delivery/../invited-v2.encrypted',headers)).code,403)
})
test('delivery accepts encrypted replies only and rejects extra fields',async()=>{
 const {recipient}=await deliveryKeys()
 const {Keypair}=await import('@stellar/stellar-sdk')
 const ctx={sale:invitation.sale,account:Keypair.random().publicKey(),slot:0}
 const reply=await sealAllocation(ctx,'ab'.repeat(32),recipient,1n)
 assert(validEnvelope(reply,true))
 assert(!validEnvelope(reply))
 assert(!validEnvelope({...reply,password:'extra'},true))
 assert(!validEnvelope({format:'veil-reveal-v1'}))
})
