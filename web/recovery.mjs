import {bidder} from './bidder.mjs'
import {receiveAllocation} from './allocation.mjs'
import build from './opening-calculator.mjs'

export async function calculator(bytes){
 const hash=await crypto.subtle.digest('SHA-256',bytes)
 const hex=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
 if(hex!=='4aec68c58f1a6a7b8367fec01861877ee83260244760a6eaf77f7519d828f816')throw Error('Unexpected opening circuit.')
 return bidder(await build(bytes))
}

export async function loadCalculator(){
 const response=await fetch(new URL('./opening.wasm',import.meta.url),{credentials:'omit'})
 if(!response.ok)throw Error('Opening circuit unavailable.')
 return calculator(await response.arrayBuffer())
}

export async function recoverAllocation(api,context,{round,vault},backup,password,envelope){
 if(!backup||backup.length>16384||JSON.parse(backup)?.format!=='veil-reveal-v1')throw Error('Encrypted backup required.')
 if(!password||password.length>1024)throw Error('Backup password required.')
 let updated
 if(envelope){
  if(envelope.length>4096)throw Error('Invalid allocation envelope.')
  updated=await receiveAllocation(api,context,backup,password,round,JSON.parse(envelope))
 }
 const balance=await api.recover(context,updated||backup,password,round,vault)
 return {balance,updated}
}
