import {Address,Asset,Contract,Networks,StrKey,nativeToScVal,scValToNative,xdr} from '@stellar/stellar-sdk'
import {Buffer} from 'buffer'
import {prepareBoundBid} from './allocation.mjs'
import {ledgerRead} from './ledger.mjs'
import {claimsHash,tokenHash} from './claims.mjs'

const hex=bytes=>Buffer.from(bytes).toString('hex')
export function eligibleBidder(round,vault,bond,account,now){
 const slot=round.bidders.indexOf(account)
 if(slot<0||slot>1||!StrKey.isValidEd25519PublicKey(account))throw Error('This wallet is not invited.')
 if(round.cancelled||round.notes.length||BigInt(now)>=round.close)throw Error('Private bidding has closed.')
 if(round.bids[slot]!=null)throw Error('This wallet already submitted a bid.')
 if(!vault.funded||vault.reclaimed||bond.amount!==1000000000n||bond.returned[slot]||
    bond.asset!==Asset.native().contractId(Networks.TESTNET))throw Error('Unexpected reserve or bond.')
 return slot
}

// sale and token must come from the approved deployment record, never a URL.
export async function readPrivateRound(server,{sale,token}){
 const saleContract=new Contract(sale),reserve=new Contract(token)
 const [network,{entries},locked]=await Promise.all([server.getNetwork(),
  server.getLedgerEntries(saleContract.getFootprint(),reserve.getFootprint()),
  ledgerRead(server,reserve,'holding',new Address(sale).toScVal())])
 const instance=id=>entries.find(e=>Address.fromScAddress(e.val.contractData().contract()).toString()===id).val.contractData().val().instance()
 const auction=instance(sale)
 if(network.passphrase!==Networks.TESTNET||hex(auction.executable().wasmHash())!==claimsHash||
    hex(instance(token).executable().wasmHash())!==tokenHash)throw Error('Unexpected private round.')
 const get=i=>scValToNative(auction.storage().find(p=>p.key().u32()===i).val())
 const round=get(0),bond=get(1),vault=get(2)
 if(vault.token!==token||bond.amount!==1000000000n||bond.asset!==Asset.native().contractId(Networks.TESTNET)||
    round.bidders.length!==2||round.bidders[0]===round.bidders[1])throw Error('Unexpected deployment terms.')
 return {round:{...round,bids:round.bids.map(b=>b==null?null:hex(b)),notes:round.notes.map(hex)},bond,vault,locked}
}
export async function registrationContext(server,{sale,token},account){
 const {round,bond,vault,locked}=await readPrivateRound(server,{sale,token})
 const slot=eligibleBidder(round,vault,bond,account,Math.floor(Date.now()/1000))
 if(vault.token!==token||locked<1000000000000000n)throw Error('Token reserve is missing.')
 return {sale,slot,account}
}

export async function prepareRegistration(api,context,lots,password){
 const {bid,backup,recipient}=await prepareBoundBid(api,context,lots,password)
 const {sale,slot,account}=context
 return Object.freeze({backup,publicRecord:Object.freeze({sale,slot,account,bid,recipient})})
}

// Re-read the round and check the saved file before constructing the wallet operation.
export async function registrationOperation(server,deployment,account,prepared,savedFile){
 const {sale,slot}=await registrationContext(server,deployment,account)
 const record=prepared.publicRecord
 if(record.sale!==sale||record.slot!==slot||record.account!==account||!/^[0-9a-f]{64}$/.test(record.bid)||
    !savedFile||savedFile!==prepared.backup)throw Error('Bidder or backup changed.')
 return new Contract(sale).call('register_bid',nativeToScVal(slot,{type:'u32'}),xdr.ScVal.scvBytes(Buffer.from(record.bid,'hex')))
}

