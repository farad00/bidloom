import {fileURLToPath} from 'node:url'
import {rolldown} from 'rolldown'
import {mkdirSync,writeFileSync,readFileSync,copyFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const local=process.argv.includes('--pool-local')
const dir=local?'privacy/target/pool-preview':'submission/public'
mkdirSync(dir,{recursive:true})
const bundle=await rolldown({
 input:'web/network.js',platform:'browser',
 resolve:{alias:{buffer:fileURLToPath(import.meta.resolve('buffer/index.js'))}},
 transform:{define:{'process.env.NODE_ENV':'"production"','process.env.NODE_DEBUG':'undefined'}},
 onLog(level,log,normal){
  if(log.code==='UNRESOLVED_IMPORT')throw Error(log.message)
  normal(level,log)
 },
 plugins:[{name:'public-testnet',load(id){
  if(!local&&/[\\/]round-page\.mjs$/.test(id)){
   const src=readFileSync(id,'utf8')
   assert(src.includes(' if(!guest&&!owner){'))
   return src.slice(0,src.indexOf(' if(!guest&&!owner){')).replace("recorded=location.origin!=='http://localhost:4193'","recorded=true")+'\n}'
  }

  if(id.endsWith('/invitation.mjs')||id.endsWith('\\invitation.mjs'))return 'export const invitation=null'
  if(id.endsWith('/invite.mjs')||id.endsWith('\\invite.mjs'))return 'export function invitePage(){location.hash="proof"}'
 }}]
})
const {output}=await bundle.generate({format:'es',entryFileNames:'app.js',chunkFileNames:'[name].js',minify:true,sourcemap:false})
await bundle.close()
const html=readFileSync('web/index.html','utf8').replace('src="./network.js"','src="./app.js"')
assert(html.includes('src="./app.js"'))
const files=new Map([['index.html',html]])
for(const item of output){
 assert(item.type==='chunk'&&/^[\w.-]+\.js$/.test(item.fileName))
 assert(!item.code.includes('PRIVATE_INVITATION_PLACEHOLDER'))
 assert(!item.code.includes('PRIVATE_INVITATION_PLACEHOLDER'))
 assert(!/privacy\/target|BEGIN PRIVATE KEY|\.dpapi|\/delivery\/|S[A-Z2-7]{55}\b/.test(item.code))
 files.set(item.fileName,item.code)
}
for(const f of ['inter.woff2','space-grotesk.woff2','inter-LICENSE.txt','space-grotesk-LICENSE.txt','bidloom.css','portfolio.css','analytics.css','wallet.css','opening.wasm'])files.set(f,readFileSync('web/'+f))
if(!local)files.set('order.wasm',readFileSync('privacy/target/zk/order_js/order.wasm'))
for(const old of readdirSync(dir))assert(files.has(old),'Use a fresh release directory. Unexpected file '+old)
for(const [name,data] of files)writeFileSync(dir+'/'+name,data)
console.log('Public Testnet application', [...files.keys()])

