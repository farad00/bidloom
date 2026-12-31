import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {invitation} from './web/invitation.mjs'
const origin='http://localhost:4193'
export const prefix='privacy/target/mail/'+invitation.sale
const base='/delivery/'+invitation.sale
export function validEnvelope(obj,reply=false){
 if(!obj||Object.keys(obj).sort().join(',')!=='data,iv,sender,version'||obj.version!==(reply?1:'veil-submission-v1'))return false
 return Object.entries({sender:65,iv:12,data:reply?24:114}).every(([k,n])=>{
  if(typeof obj[k]!=='string')return false
  const buf=Buffer.from(obj[k],'base64')
  return buf.length===n&&buf.toString('base64')===obj[k]&&(k!=='sender'||buf[0]===4)
 })
}
export async function delivery(req,res,basePath=base,mail=prefix){
 const finish=(code,value={})=>{
  res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'})
  res.end(JSON.stringify(value))
 }
 if(req.headers.host!=='localhost:4193'||req.headers['sec-fetch-site']!=='same-origin'||req.headers['x-veil']!=='1')return finish(403)
 try{
  if(req.method==='GET'&&req.url===basePath+'/status'){
   return finish(200,{ready:existsSync(mail+'.ready'),received:existsSync(mail+'.in')})
  }
  if(req.method==='GET'&&req.url===basePath){
   if(!existsSync(mail+'.out'))return finish(404)
   const reply=JSON.parse(readFileSync(mail+'.out','utf8'))
   if(!validEnvelope(reply,true))return finish(422)
   return finish(200,reply)
  }
  if(req.method!=='POST'||req.url!==basePath||req.headers.origin!==origin||req.headers['content-type']!=='application/json')return finish(403)
  if(existsSync(mail+'.ready')||existsSync(mail+'.in'))return finish(409)
  let body=''
  for await(const chunk of req){body+=chunk.toString('utf8');if(body.length>1024)return finish(413)}
  const file=JSON.parse(body)
  if(!validEnvelope(file))return finish(422)
  writeFileSync(mail+'.in',JSON.stringify(file),{flag:'wx'})
  finish(201)
 }catch{finish(400)}
}
