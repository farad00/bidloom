import {allocation,unit,format} from './math.mjs'

export function position(s,b,holding,owner,now=Math.floor(Date.now()/1000)){
 const created=s.creator===owner
 if(!created&&!b&&holding===0n)return null
 const result={created,holding,locked:0n,refund:0n,tokens:0n,action:'View',priority:4,deadline:null}
 if(s.state===0){
  if(b)result.locked=100n*unit
  if(now<s.close){
   result.action=b?'Sealed':'Bidding'
   result.deadline=s.close
  }else if(now<s.end){
   result.action=b?(b.lots?'Revealed':'Reveal bid'):'Reveal phase'
   if(b&&!b.lots)result.priority=0
   result.deadline=s.end
  }else if(s.lots===0n||now>=s.expiry){
   result.action='Cancel sale'
   result.priority=1
  }else{
   result.action='Awaiting funding'
   result.deadline=s.expiry
   result.priority=2
  }
 }else if(b&&!b.claimed){
  const cost=s.state===1?allocation(b.prefix,BigInt(b.lots),s.lots):0n
  result.refund=100n*unit-cost
  result.tokens=cost*1000000n
  result.action=cost?'Claim allocation':'Claim refund'
  result.priority=1
 }else if(s.state===2){
  result.action=created&&s.y===0n?'Recover supply':'Cancelled'
  if(result.action==='Recover supply')result.priority=1
 }else result.action='Trade'
 return result
}
export function amount(value){
 const [whole,fraction]=format(value).split('.')
 const digits=fraction.replace(/0+$/,'')
 return BigInt(whole).toLocaleString('en-US')+(digits?'.'+digits:'')
}
export function remaining(deadline,now=Math.floor(Date.now()/1000)){
 const n=Number(deadline)-now
 if(n<=0)return 'Phase ended · Refresh'
 const h=Math.floor(n/3600),m=Math.floor(n%3600/60)
 return (h?h+'h ':'')+m+'m '+n%60+'s left'
}
