import {contract,Contract,Asset,Networks} from '@stellar/stellar-sdk'
import {createHash} from 'node:crypto'
import {bidScope} from '../web/bidder.mjs'

const keyHash='46b2b4334d3ab7567152a43172163aca99eb8deca1de3a5d54bfb6b551311ec7'
const hash=b=>createHash('sha256').update(b).digest('hex')
const number=b=>BigInt('0x'+b.toString('hex'))

// Encode unsigned calls only. The caller must authenticate the network,
// contract code and latest round. The auction itself verifies the proof.
export async function auctionClient(wasm,sale){
 const spec=await contract.Spec.fromWasm(wasm)
 const instance=new Contract(sale)
 const args=(method,data)=>spec.funcArgsToScVals(method,data)
 const call=(method,data={})=>instance.call(method,...args(method,data))
 const escrow=spec.funcs().some(fn=>fn.name().toString()==='escrow')
 const claims=spec.funcs().some(fn=>fn.name().toString()==='withdraw')
 return {
  ...(claims?{
   vault:()=>call('vault'),
   fund:()=>call('fund'),
   reclaim:()=>call('reclaim'),
   async withdraw(round,vault,{slot,amount,packet}){
    if(![0,1].includes(slot)||round.cancelled||round.notes.length!==2||!vault.funded)throw Error('Unavailable allocation')
    const p=Buffer.from(packet)
    if(p.length!==1152||typeof amount!=='bigint'||amount<1n||amount>1000000000000000n)throw Error('Invalid withdrawal')
    if(hash(p.subarray(0,768))!=='407e83ff6b9da0b8ed0545916112510936e85c841d1cf10b732687ea4695474c')throw Error('Unexpected withdrawal key')
    const word=i=>p.subarray(1024+32*i,1056+32*i)
    const scope=await bidScope(sale,slot,round.bidders[slot].toString())
    if(!word(0).equals(Buffer.from(round.notes[slot]))||number(word(1))!==scope||
       number(word(2))!==vault.withdrawn[slot]||number(word(3))!==amount)throw Error('Stale or mismatched withdrawal')
    const proof={a:p.subarray(768,832),b:p.subarray(832,960),c:p.subarray(960,1024)}
    return call('withdraw',{slot,amount,proof})
   }
  }:{}),
  ...(escrow?{
   escrow:()=>call('escrow'),
   refund(slot){
    if(![0,1].includes(slot))throw Error('Invalid refund slot')
    return call('refund',{slot})
   }
  }:{}),
  constructorArgs(first,second,close,expiry,token,sponsor){
   if(first===second||close>=expiry)throw Error('Invalid round')
   const data={first,second,close,expiry}
   if(escrow)data.asset=Asset.native().contractId(Networks.TESTNET)
   if(claims){
    if(!token||token===data.asset||token===sale||!sponsor||sponsor===sale)throw Error('Invalid reserve')
    Object.assign(data,{token,sponsor})
   }
   return args('__constructor',data)
  },
  info:()=>call('info'),
  read:val=>spec.funcResToNative('info',val),
  cancel:()=>call('cancel'),
  register(slot,commitment){
   if(![0,1].includes(slot)||!/^([a-f0-9]{64})$/.test(commitment)||/^0+$/.test(commitment))throw Error('Invalid bid')
   return call('register_bid',{slot,bid:Buffer.from(commitment,'hex')})
  },
  async settle(round,bytes){
   const p=Buffer.from(bytes)
   if(p.length!==1440||hash(p.subarray(0,960))!==keyHash)throw Error('Wrong packet or auction key')
   if(round.cancelled||round.notes.length||round.bids.length!==2||round.bidders.length!==2)throw Error('Invalid round')
   const word=i=>p.subarray(1216+32*i,1248+32*i)
   for(let slot=0;slot<2;slot++){
    if(!round.bids[slot]||!word(slot).equals(round.bids[slot]))throw Error('Registered bid mismatch')
    if(number(word(slot+5))!==await bidScope(sale,slot,round.bidders[slot].toString()))throw Error('Wrong auction or bidder')
   }
   const raised=number(word(4))
   if(raised<20000000n||raised>1000000000n||raised%10000000n)throw Error('Invalid total')
   const proof={a:p.subarray(960,1024),b:p.subarray(1024,1152),c:p.subarray(1152,1216)}
   return call('settle',{proof,first:word(2),second:word(3),raised})
  }
 }
}
