import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs'
import {StrKey} from '@stellar/stellar-sdk'
import {delivery} from '../preview-delivery.mjs'

const base='privacy/target/sessions/'
const origin='http://localhost:4193'
const read=p=>existsSync(p)?JSON.parse(readFileSync(p,'utf8')):null
const now=()=>Math.floor(Date.now()/1000)
const running=new Map()
function processStep(program,args,input,dir,collect=false){
 return new Promise((resolve,reject)=>{
  const child=spawn(program,args,{windowsHide:true,env:{...process.env,BIDLOOM_JOB:dir}})
  let out='',err=''
  child.stdout.on('data',b=>{if(collect)out+=b})
  child.stderr.on('data',b=>{err=(err+b).slice(-1600)})
  child.on('error',reject)
  child.stdin.on('error',()=>{})
  child.on('close',code=>code===0?resolve(out.trim()):reject(Error(collect?'Local key storage failed':err||'Coordinator stopped')))
  child.stdin.end(input)
 })
}
// Only the disposable sponsor secret is protected here. No visitor signing keys.
async function secret(dir){
 const file=dir+'/sponsor.dpapi'
 const ps=script=>['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';"+script]
 if(!existsSync(file)){
  const value=await processStep('powershell.exe',ps('[Console]::In.ReadToEnd() | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString'),randomBytes(64).toString('base64'),dir,true)
  if(!value)throw Error('Local key storage failed')
  writeFileSync(file,value,{flag:'wx'})
 }
 const seed=await processStep('powershell.exe',ps('$s=ConvertTo-SecureString ([Console]::In.ReadToEnd());[Net.NetworkCredential]::new("",$s).Password'),readFileSync(file),dir,true)
 if(Buffer.from(seed,'base64').length!==64)throw Error('Local key storage failed')
 return seed
}
export function sessionKey(kind,owner){
 if(kind==='demo'&&owner==='guest')return 'demo-guest'
 if(!['bid','pool'].includes(kind)||!StrKey.isValidEd25519PublicKey(owner))throw Error('Invalid session')
 return kind+'-'+owner
}
const pathFor=key=>base+key+'.json'
function save(job){
 const path=pathFor(job.key)
 writeFileSync(path+'.tmp',JSON.stringify(job))
 renameSync(path+'.tmp',path)
}
function view(job){
 const {dir,kind,phase,message}=job
 const file=read(dir+(kind==='bid'?'/auction.json':'/traders.json'))
 const data=kind==='bid'?file:kind==='demo'?file?.buy:file?.walletBuy
 const receipts=Object.entries(file?.tx||{}).filter(([,t])=>t.ledger).map(([name,t])=>({name,hash:t.hash,ledger:t.ledger}))
 const invite=read(dir+(kind==='bid'?'/invite.json':'/wallet-invite.json'))
 return {phase,message,receipts,close:data?.close,deadline:data?.deadline??data?.expiry,invite,executor:data?.executor}
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function coordinate(job){
 const {dir,owner,kind}=job
 const update=(phase,message)=>{Object.assign(job,{phase,message});save(job)}
 try{
  const seed=await secret(dir)
  const step=stage=>processStep(process.execPath,kind==='bid'?['privacy/invited.mjs',stage,'1',owner]:['privacy/trade-live.mjs',stage,owner],seed,dir)
  if(kind==='bid'){
   if(!existsSync(dir+'/invite.json')){
    update('setup','Preparing the auction and funding a second bidder…')
    for(const stage of ['prepare','token','open'])await step(stage)
   }
   const {close,expiry}=read(dir+'/auction.json')
   update('ready','Ready for your encrypted bid')
   while(!existsSync(dir+'/mail.in')){
    if(now()>expiry)return update('expired','Settlement window closed. Check your bond below.')
    await delay(3500)
   }
   if(!existsSync(dir+'/auction.settlement.json')){
    update('proving','Checking both bids and generating the proof…')
    await step('prove')
   }
   update('waiting','Proof checked. Settlement starts after bidding closes.')
   await delay(Math.max(0,close+6-now())*1000)
   update('settling','Submitting the proof to Stellar…')
   await step('settle')
   return update('complete','Allocation ready. Recover your allocation and return your bond below.')
  }
  update('setup','Preparing disposable Testnet accounts…')
  if(!read(dir+'/traders.json')?.tx.accounts?.ledger)await step('setup')
  if(kind==='demo'){
   update('proving','Generating proofs and registering four pooled buys…')
   await step('buy')
   if(!read(dir+'/traders.json')?.buy?.verified)throw Error('Incomplete settlement')
   return update('complete','All four payouts verified. No assets remain in the executor.')
  }
  if(!existsSync(dir+'/wallet-invite.json')){
   update('setup','Opening the VORB pool and registering three test participants…')
   await step('wallet-open')
  }
  const {close}=read(dir+'/wallet-invite.json')
  update('ready','Three test orders are registered. Add your order below.')
  await delay(Math.max(0,close+7-now())*1000)
  update('settling','Checking deposits and settling the batch…')
  await step('wallet-settle')
  if(!read(dir+'/wallet-invite.json').claim)return update('expired','Batch closed without settlement. Check refund status.')
  update('complete','Settlement confirmed. Claim your VORB below.')
 }catch(e){
  const reason=String(e.message)
  const hint=/friendbot|429/i.test(reason)?'Friendbot is busy.':/ENOTFOUND|fetch failed|timeout/i.test(reason)?'Testnet is unreachable.':/key storage/i.test(reason)?'Windows could not restore the local coordinator key.':/pool changed|reserve/i.test(reason)?'Pool reserves changed.':'The coordinator could not complete this step.'
  console.warn('[Bidloom]',kind,job.phase,hint,reason.match(/(?:[a-z-]+\.mjs:\d+)/i)?.[0]||'')
  update('error',hint+' Retry this round or check its receipts.')
 }
}
function resume(job){
 if(running.has(job.key))return
 running.set(job.key,coordinate(job).finally(()=>running.delete(job.key)))
}
export function allowed(req){
 return req.headers.host==='localhost:4193'&&req.headers['sec-fetch-site']==='same-origin'&&req.headers['x-veil']==='1'&&
 (req.method==='GET'||(req.method==='POST'&&req.headers.origin===origin&&req.headers['content-type']==='application/json'))
}
export async function coordinator(req,res,next){
 if(!req.url.startsWith('/_round/'))return next()
 const end=(code,value={})=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'});res.end(JSON.stringify(value))}
 if(!allowed(req))return end(403)
 try{
  const [, ,kind,owner,action,...rest]=req.url.split('/')
  const key=sessionKey(kind,owner)
  let job=read(pathFor(key))
  if(action==='delivery'&&job&&kind==='bid'){
   const invite=read(job.dir+'/invite.json')
   if(!invite||rest[0]!==invite.sale)return end(404)
   return delivery(req,res,'/_round/bid/'+owner+'/delivery/'+invite.sale,job.dir+'/mail')
  }
  if(rest.length)return end(404)
  if(req.method==='GET'&&action==='status'){
   if(!job)return end(200,{phase:'idle'})
   if(!['error','complete','expired'].includes(job.phase)&&!running.has(key))resume(job)
   return end(200,view(job))
  }
  if(req.method!=='POST')return end(405)
  let raw=''
  for await(const buf of req){raw+=buf;if(raw.length>1600)return end(413)}
  if(action==='repeat'&&kind==='demo'&&job?.phase==='complete'&&!running.has(key)){
   renameSync(pathFor(key),job.dir+'/completed.json')
   job=null
  }else if(action==='repeat')return end(409)
  if(action==='start'||action==='repeat'){
   if(!job||job.phase==='expired'){
    if(running.size>=4)return end(429)
    const dir=base+randomBytes(16).toString('hex')
    mkdirSync(dir,{recursive:true})
    job={dir,key,kind,owner,phase:'setup',message:'Starting Testnet coordinator…'}
    save(job)
   }
   if(job.phase==='error'){job.phase='setup';job.message='Resuming this round…';save(job)}
   if(job.phase!=='complete')resume(job)
   return end(200,view(job))
  }
  if(action==='order'&&job&&kind==='pool'){
   const {executor,order,encrypted}=JSON.parse(raw)
   const invite=read(job.dir+'/wallet-invite.json')
   if(!invite||executor!==invite.executor||now()>=invite.close||!/^[a-f0-9]{64}$/.test(order)||!/^[a-zA-Z0-9+/]{512}$/.test(encrypted))return end(400)
   writeFileSync(job.dir+'/order-'+order+'.enc',encrypted,{flag:'wx',flush:true})
   return end(201)
  }
  return end(404)
 }catch{return end(400)}
}
