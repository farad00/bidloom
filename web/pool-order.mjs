import {Buffer} from 'buffer'
import {Contract,Networks,scValToNative,nativeToScVal,xdr} from '@stellar/stellar-sdk'
import builder from './opening-calculator.mjs'
import {poolScopes} from './pool-batch.mjs'
import {quote} from './math.mjs'
import {verifyProof} from './verify-claims.mjs'

export const pool='CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5'
export const asset='CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD'
export const deposit=2000000n
const code='caa65a1c14ac00f756cccaa7dd40214da8136296ae6033269591fb195d7765d6'
const check=(ok,msg='Unexpected batch terms.')=>{if(!ok)throw Error(msg)}
export const hex=b=>Buffer.from(b).toString('hex')
export function orderMinimum(x,y,size){
 check(size>=100000n&&size<=deposit,'Enter 0.01 to 0.2 test XLM.')
 const total=size+3000000n
 const minimum=quote(x,y,total)*size*995n/(1000n*total)
 check(minimum>0n)
 return minimum
}
export async function orderHash(wasm,scope,size,minimum,nonce){
 check(size>0n&&size<=deposit&&minimum>0n&&minimum<=10n**16n&&nonce>0n&&nonce<2n**248n)
 const calc=await builder(wasm)
 const out=await calc.calculateWitness({scope,deposit,size,minimum,nonce},true)
 return out[1].toString(16).padStart(64,'0')
}
export async function encryptOrder(pub,scope,size,minimum,nonce){
 const key=await crypto.subtle.importKey('spki',Buffer.from(pub,'base64'),{name:'RSA-OAEP',hash:'SHA-256'},false,['encrypt'])
 const data=Buffer.from([scope,size,minimum,nonce].join('|'))
 return Buffer.from(await crypto.subtle.encrypt({name:'RSA-OAEP'},key,data)).toString('base64')
}
export function phase(b,now){
 if(b.paid[3])return b.notes.length?'Paid':'Refunded'
 if(b.orders[3]==null)return now<b.close?'Register':'Closed'
 if(b.notes.length)return 'Redeem'
 if(now>=b.close&&(now>b.deadline||b.orders.some(o=>o==null)))return 'Refund'
 return 'Waiting'
}
export async function inspect(server,invite,wallet){
 const {executor,accounts}=invite
 const deadline=BigInt(invite.deadline)
 const scope=(await poolScopes({executor,accounts,pool,asset,buy:true,round:1n,deadline}))[3]
 check(wallet===accounts[3],'Connect the invited Testnet wallet.')
 const contract=new Contract(executor)
 const [net,{entries},ledger]=await Promise.all([server.getNetwork(),server.getLedgerEntries(contract.getFootprint()),server.getLatestLedger()])
 check(net.passphrase===Networks.TESTNET)
 const instance=entries[0]?.val.contractData().val().instance()
 check(instance&&hex(instance.executable().wasmHash())===code)
 const b=scValToNative(instance.storage().find(p=>p.key().switch().name==='scvU32'&&p.key().u32()===0).val())
 check(b.buy===true&&b.deposit===deposit&&b.deadline===deadline&&b.close===BigInt(invite.close)&&accounts.every((a,i)=>a===b.traders[i]))
 const now=BigInt(ledger.ledgerCloseTime??Math.floor(Date.now()/1000))
 return {contract,b,scope,action:phase(b,now)}
}
const slot=nativeToScVal(3,{type:'u32'})
export function operation(ctx,action,arg){
 const {contract,b,scope}=ctx
 check(ctx.action===action,'Batch changed. Refresh before signing.')
 if(action==='Refund')return contract.call('refund',slot)
 if(action==='Register'){
  check(/^[a-f0-9]{64}$/.test(arg)&&!/^0+$/.test(arg)&&b.orders.slice(0,3).every(Boolean))
  return contract.call('register',slot,xdr.ScVal.scvBytes(Buffer.from(arg,'hex')))
 }
 check(action==='Redeem'&&arg,'Settlement proof is not available yet.')
 const amount=BigInt(arg.amount),refund=BigInt(arg.refund)
 const proof=Object.fromEntries(['a','b','c'].map(k=>[k,Buffer.from(arg.proof[k],'hex')]))
 verifyProof('redeem',proof,[BigInt('0x'+hex(b.notes[3])),scope,amount,refund])
 const u64=n=>nativeToScVal(n,{type:'u64'})
 const map=xdr.ScVal.scvMap(Object.entries(proof).map(([k,v])=>new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol(k),val:xdr.ScVal.scvBytes(v)})))
 return contract.call('redeem',slot,u64(amount),u64(refund),map)
}
