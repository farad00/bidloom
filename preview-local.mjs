import {readFileSync} from 'node:fs'
import {delivery} from './preview-delivery.mjs'
import {createServer} from 'node:http'
import {pages} from './preview-assets.mjs'
export const preview=createServer((req,res)=>{
 if(req.url.startsWith('/delivery/'))return delivery(req,res)
 const item=pages.get(req.url.split('?')[0])
 if(req.headers.host!=='localhost:4193'||!item||!['GET','HEAD'].includes(req.method)){
  res.writeHead(404).end()
  return
 }
 res.writeHead(200,{'Content-Type':item[0],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'})
 res.end(req.url.split('?')[0]==='/invitation.mjs'?readFileSync('web/invitation.mjs'):item[1])
})
if(process.argv[1]?.endsWith('preview-local.mjs'))preview.listen(4193,'localhost',()=>console.log('Veil local preview at http://localhost:4193/#invite'))
