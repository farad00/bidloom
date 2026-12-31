import {StrKey} from '@stellar/stellar-sdk'
import {quote} from './math.mjs'

// The on-chain executor must derive the same values from immutable round terms.
export async function poolScopes({executor,pool,asset,round,deadline,buy,accounts}){
 if(![executor,pool,asset].every(id=>StrKey.isValidContract(id))||new Set([executor,pool,asset]).size!==3||
    !Array.isArray(accounts)||accounts.length!==4||new Set(accounts).size!==4||!accounts.every(id=>StrKey.isValidEd25519PublicKey(id))||
    ![round,deadline].every(v=>typeof v==='bigint'&&v>0n&&v<2n**64n)||typeof buy!=='boolean')
  throw Error('Invalid batch terms.')
 const text=['VEIL_POOL_V1','TESTNET',executor,pool,asset,round,deadline,buy?'BUY':'SELL',...accounts].join('|')
 return Promise.all(accounts.map(async (_,slot)=>{
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text+'|'+slot))
  return new Uint8Array(hash,0,31).reduce((n,b)=>n*256n+BigInt(b),0n)
 }))
}

// Caller must verify the proof and obtain the pool and registered orders from Stellar.
export async function checkPoolSignals(terms,{x,y,deposit,orders,now},signals){
 const cap=10n**16n
 const scopes=await poolScopes(terms)
 if(!Array.isArray(signals)||signals.length!==17||!signals.every(n=>typeof n==='bigint'&&n>=0n)||
    typeof now!=='bigint'||now<0n||now>terms.deadline||!Array.isArray(orders)||orders.length!==4||
    ![x,y,deposit].every(n=>typeof n==='bigint'&&n>0n&&n<=cap))throw Error('Invalid or expired batch.')
 const [input,output]=signals.slice(8,10)
 const [a,b]=terms.buy?[x,y]:[y,x]
 if(input<4n||input>deposit*4n||input+a>cap||output<4n||quote(a,b,input)!==output||
   ![...orders].every((n,i)=>n===signals[i])||![...scopes,deposit,a,b].every((n,i)=>n===signals[i+10]))
  throw Error('Batch does not match live orders and reserves.')
 return {input,output,notes:signals.slice(4,8)}
}
