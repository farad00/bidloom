import test from 'node:test'
import assert from 'node:assert/strict'
import {loadExchange,saveExchange,filename} from '../web/order-file.mjs'
import {generateKeyPairSync,privateDecrypt} from 'node:crypto'
import {encryptOrder} from '../web/pool-order.mjs'
import trades from '../web/trade-receipts.json' with {type:'json'}
test('local order file preserves previous records and refuses changed invitations or denied writes',async()=>{
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072})
 const invite={accounts:trades[0].accounts,publicKey:publicKey.export({format:'der',type:'spki'}).toString('base64')}
 const encrypted=await encryptOrder(invite.publicKey,1n,2n,3n,4n)
 let file=new Blob([JSON.stringify({version:'veil-wallet-order-v1',invite,records:[]})])
 const handle={name:filename,getFile:async()=>file,requestPermission:async()=> 'granted',createWritable:async()=>({write:async s=>{file=new Blob([s])},close:async()=>{},abort:async()=>{}})}
 for(const order of trades[0].orders)await saveExchange(handle,invite,order,encrypted)
 await assert.rejects(saveExchange(handle,{...invite,close:1},trades[0].orders[0],encrypted))
 await assert.rejects(saveExchange({...handle,requestPermission:async()=>'denied'},invite,trades[0].orders[0],encrypted))
 const {records}=await loadExchange(handle)
 assert.equal(records.length,4)
 assert.equal(privateDecrypt({key:privateKey,oaepHash:'sha256'},Buffer.from(records[3].encrypted,'base64')).toString(),'1|2|3|4')
})
