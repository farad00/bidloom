import test from 'node:test'
import assert from 'node:assert/strict'
import {saveAndCheck,readBackup,rememberBid,savedBid,forgetBid,backupSource} from '../web/bid-device.mjs'
import {saveBid} from '../web/backup.mjs'
test('native save reads the actual file back after closing it',async()=>{
 const log=[]
 const picker=async()=>({
  createWritable:async()=>({write:async v=>log.push(v),close:async()=>log.push('closed')}),
  getFile:async()=>{log.push('read');return new Blob(['test data'])}
 })
 assert.equal(await saveAndCheck(picker,'bid.json','test data'),'test data')
 assert.deepEqual(log,['test data','closed','read'])
 await assert.rejects(saveAndCheck(picker,'bid.json','different'),/does not match/)
 await assert.rejects(saveAndCheck(async()=>{throw new DOMException('Cancelled','AbortError')},'bid.json','test'),{name:'AbortError'})
 await assert.rejects(readBackup(new Blob(['a'.repeat(16385)])),/16 KB/)
})
test('private bid reuse only matches the encrypted bid for this sale, wallet, slot and commitment',async()=>{
 const ctx={sale:'sale1',slot:0,account:'holder1',bid:'commitment'}
 const text=await saveBid({n:1},'testing-only-password')
 rememberBid(ctx,'{"n":1}')
 assert.equal(savedBid(ctx,ctx.bid),null)
 rememberBid(ctx,text)
 assert.equal(savedBid(ctx,ctx.bid),text)
 for(const change of [{slot:1},{account:'holder2'},{sale:'sale2'}])assert.equal(savedBid({...ctx,...change},ctx.bid),null)
 assert.equal(savedBid(ctx,'other'),null)
 forgetBid()
 assert.equal(savedBid(ctx,ctx.bid),null)
})
test('choosing a file never silently reuses the saved encrypted copy',async()=>{
 const el={parentElement:{},files:[],focus(){}},btn={}
 const source=backupSource({},()=>btn,el,'cached')
 assert.equal(await source().text(),'cached')
 btn.onclick()
 assert.equal(source(),undefined)
 el.files=[new Blob(['selected'])]
 assert.equal(await source().text(),'selected')
 btn.onclick()
 assert.equal(await source().text(),'cached')
})
