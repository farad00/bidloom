import {createServer} from 'node:http'
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
const dir='privacy/target/',root=dir+'pool-preview/'
const files=new Set(readdirSync(root).filter(f=>/^[\w.-]+\.(html|js|css|wasm)$/.test(f)))
const types={js:'text/javascript',html:'text/html',css:'text/css',wasm:'application/wasm'}
const host='localhost:4218'
const handler=async(req,res)=>{
 const end=(code,data='')=>{res.statusCode=code;res.end(data)}
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Cross-Origin-Resource-Policy','same-origin')
 if(req.method==='GET'&&['127.0.0.1:4218','[::1]:4218'].includes(req.headers.host)){
  res.setHeader('Location','http://'+host+'/#launch/1')
  return end(302)
 }
 if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host)return end(403)
 try{
  if(req.method==='GET'){
   const file=req.url==='/'?'index.html':req.url.slice(1)
   if(file==='batch'){
    res.setHeader('Content-Type','application/json')
    return end(200,readFileSync(dir+'wallet-invite.json'))
   }
   if(file==='order.wasm'||files.has(file)){
    res.setHeader('Content-Type',types[file.split('.').pop()])
    return end(200,readFileSync(file==='order.wasm'?dir+'zk/order_js/order.wasm':root+file))
   }
  }
  if(req.method==='POST'&&req.url==='/order'&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json'){
   let raw=''
   for await(const chunk of req){raw+=chunk;if(raw.length>1500)return end(413)}
   const {order,encrypted,executor}=JSON.parse(raw)
   const invite=JSON.parse(readFileSync(dir+'wallet-invite.json'))
   if(executor!==invite.executor||Date.now()>=invite.close*1000||!/^[a-f0-9]{64}$/.test(order)||!/^[a-zA-Z0-9+/]{512}$/.test(encrypted))return end(400)
   writeFileSync(dir+'order-'+order+'.enc',encrypted,{flag:'wx',flush:true})
   return end(201)
  }
  end(404)
 }catch(e){end(e.code==='ENOENT'?404:400)}
}
for(const address of ['127.0.0.1','::1']){
 const server=createServer(handler)
 server.on('error',err=>{
  if(address==='::1'&&['EAFNOSUPPORT','EADDRNOTAVAIL'].includes(err.code))return
  console.error(err.code==='EADDRINUSE'?'Port 4218 is busy. Check the other preview window.':err.message)
  process.exit(1)
 })
 server.listen(4218,address,()=>{if(address==='127.0.0.1')console.log('Open http://localhost:4218/#launch/1')})
}
