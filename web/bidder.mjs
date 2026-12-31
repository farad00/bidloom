import {StrKey} from '@stellar/stellar-sdk'
import {saveBid,openBid} from './backup.mjs'

const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')
const word=n=>n.toString(16).padStart(64,'0')
const deposit=1000000000n
export async function bidScope(sale,slot,account){
 if(!StrKey.isValidContract(sale)||![0,1].includes(slot)||!StrKey.isValidEd25519PublicKey(account))throw Error('Invalid auction, slot or bidder.')
 const text=['VEIL_BATCH_V1','TESTNET',sale,slot,account].join('|')
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
 return BigInt('0x'+hex(new Uint8Array(digest,0,31)))
}

export function bidder(calculator){
 async function compute(context,record,paid){
  const {sale,slot,account}=context
  const scope=await bidScope(sale,slot,account)
  if(record.version!=='batch-v1'||record.slot!==slot||!record.salt.startsWith('00'))throw Error('Wrong auction backup.')
  const [,bid,note]=await calculator.calculateWitness({
   scope,lots:record.n,nonce:BigInt('0x'+record.salt),paid
  },true)
  return {bid:word(bid),note:word(note)}
 }
 async function prepare(context,lots,password){
  if(!Number.isInteger(lots)||lots<1||lots>100)throw Error('Choose 1 to 100 lots.')
  if(typeof password!=='string'||password.length<12)throw Error('Choose a backup password of at least 12 characters.')
  const record={version:'batch-v1',id:context.sale,who:context.account,slot:context.slot,n:lots,
   salt:'00'+hex(crypto.getRandomValues(new Uint8Array(31)))}
  const {bid}=await compute(context,record,0n)
  return {bid,backup:await saveBid(record,password)}
 }
 async function verifyRecord(context,record,round,paid){
  const {slot,account}=context
  if(round.cancelled||round.bidders[slot]!==account)throw Error('Auction cancelled or wallet mismatch.')
  if(typeof paid!=='bigint'||paid<1n||paid>BigInt(record.n)*10000000n)throw Error('Invalid payment.')
  const {bid,note}=await compute(context,record,paid)
  if(bid!==round.bids[slot]||note!==round.notes[slot])throw Error('Bid or payout does not match.')
  return {tokens:paid*1000000n,refund:deposit-paid}
 }
 async function check(context,backup,password,round,paid){
  return verifyRecord(context,await openBid(backup,password,context.sale,context.account),round,paid)
 }
 // Save the privately delivered allocation only after matching both commitments.
 async function allocationBackup(context,backup,password,round,paid){
  const record=await openBid(backup,password,context.sale,context.account)
  await verifyRecord(context,record,round,paid)
  if(typeof password!=='string'||password.length<12)throw Error('Choose a strong backup password.')
  return saveBid({...record,paid:paid.toString()},password)
 }
 async function restore(context,backup,password,round,vault){
  const {sale,account,slot}=context
  if(JSON.parse(backup)?.format!=='veil-reveal-v1')throw Error('Encrypted backup required.')
  const record=await openBid(backup,password,sale,account)
  if(!/^[1-9][0-9]{0,9}$/.test(record.paid))throw Error('Missing allocation.')
  const paid=BigInt(record.paid)
  const {tokens}=await verifyRecord(context,record,round,paid)
  const prior=vault.withdrawn?.[slot]
  if(!vault.funded||typeof prior!=='bigint'||prior<0n||prior>tokens)throw Error('Invalid vault balance.')
  return {record,balance:{tokens,withdrawn:prior,available:tokens-prior}}
 }
 async function recover(context,backup,password,round,vault){
  return (await restore(context,backup,password,round,vault)).balance
 }
 // Only pass a local prover. The private witness must never be sent to an RPC.
 async function withdrawal(context,backup,password,round,vault,amount,proveLocal){
  const {record,balance:{available,withdrawn:prior}}=await restore(context,backup,password,round,vault)
  if(typeof amount!=='bigint'||amount<=0n||amount>available)throw Error('Invalid withdrawal amount.')
  const {sale,slot,account}=context
  const scope=await bidScope(sale,slot,account)
  const {packet,signals}=await proveLocal('withdraw',{scope,prior,amount,paid:BigInt(record.paid),nonce:BigInt('0x'+record.salt)})
  if(signals.length!==4||word(signals[0])!==round.notes[slot]||signals[1]!==scope||signals[2]!==prior||signals[3]!==amount)
   throw Error('Proof does not match withdrawal.')
  return {slot,amount,packet}
 }
 async function commitment(context,n,salt){
  if(!Number.isInteger(n)||n<1||n>100||!/^00[a-f0-9]{62}$/.test(salt))throw Error('Invalid bid opening.')
  return (await compute(context,{version:'batch-v1',slot:context.slot,n,salt},0n)).bid
 }
 return {prepare,check,allocationBackup,recover,withdrawal,commitment}
}
