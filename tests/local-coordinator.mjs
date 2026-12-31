import {test} from 'node:test'
import assert from 'node:assert/strict'
import {allowed,sessionKey,coordinator} from '../privacy/local-coordinator.mjs'
import {Keypair} from '@stellar/stellar-sdk'
const headers={host:'localhost:4193','sec-fetch-site':'same-origin','x-veil':'1',origin:'http://localhost:4193','content-type':'application/json'}
test('local coordinator accepts only same-origin local requests',()=>{
 assert.ok(allowed({method:'POST',headers}))
 for(const key of Object.keys(headers))assert.equal(allowed({method:'POST',headers:{...headers,[key]:'other'}}),false)
 assert.equal(allowed({method:'DELETE',headers}),false)
})
test('only valid Stellar public accounts can name wallet rounds',()=>{
 const wallet=Keypair.random().publicKey()
 assert.notEqual(sessionKey('pool',wallet),sessionKey('bid',wallet))
 for(const who of ['guest','../','G'.repeat(56),''])assert.throws(()=>sessionKey('bid',who))
 assert.throws(()=>sessionKey('demo',wallet))
})
test('coordinator rejects unexpected routes and never starts idle sessions on read',async()=>{
 const address=Keypair.random().publicKey()
 let status,value
 const res={writeHead(n){status=n},end(text){value=JSON.parse(text)}}
 for(const [url,expected] of [['_round/pool/'+address+'/status',200],['_round/pool/'+address+'/status/file',404],['_round/pool/bad/status',400]]){
  await coordinator({url:'/'+url,method:'GET',headers},res)
  assert.equal(status,expected)
  if(status===200)assert.deepEqual(value,{phase:'idle'})
 }
})
