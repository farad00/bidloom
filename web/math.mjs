export const unit=10000000n
export function parseAmount(s){
 if(!/^\d{1,10}(\.\d{1,7})?$/.test(s))throw Error('Use at most 7 decimal places.')
 const [a,b='']=s.split('.')
 const n=BigInt(a)*unit+BigInt(b.padEnd(7,'0'))
 if(n<=0n||n>1000000000n*unit)throw Error('Amount outside the allowed range.')
 return n
}
export function format(n){
 n=BigInt(n)
 return String(n/unit)+'.'+String(n%unit).padStart(7,'0')
}
export function quote(x,y,n){return y*n*9975n/(x*10000n+n*9975n)}
export function tradeDetails(pool,buy,{n,output}){
 const paid=buy?n:output,tokens=buy?output:n
 const inputReserve=buy?pool.x:pool.y
 // Compare average execution with the fee-adjusted spot quote before rounding.
 const net=n*9975n
 const impact=(net*10000n)/(inputReserve*10000n+net)
 return {price:paid*1000000n*unit/tokens,impact}
}
export function allocation(prefix,lots,total){
 const divisor=total>100n?total:100n
 return (prefix+lots)*100n*unit/divisor-prefix*100n*unit/divisor
}
export async function commitment(contractXdr,walletXdr,lots,salt){
 if(!Number.isInteger(lots)||lots<1||lots>100||salt.length!==32)throw Error('Invalid lots or salt')
 const num=new Uint8Array(4)
 new DataView(num.buffer).setUint32(0,lots,false)
 const bytes=new Uint8Array([...new TextEncoder().encode('VEIL_TESTNET_V1'),...contractXdr,...walletXdr,...num,...salt])
 return new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
}
export function tradeQuote(s,buy,input,bps=50){
 if(s.state!==1||s.x<=0n||s.y<=0n)throw Error('Trading is unavailable.')
 if(![10,50,100].includes(bps))throw Error('Choose a slippage limit.')
 const n=parseAmount(input)
 const [x,y]=buy?[s.x,s.y]:[s.y,s.x]
 if(x+n>1000000000n*unit)throw Error('Amount exceeds pool capacity.')
 const output=quote(x,y,n)
 const minimum=output*BigInt(10000-bps)/10000n
 if(!minimum)throw Error('Amount too small.')
 return {n,output,minimum}
}
