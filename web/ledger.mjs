import {Address, scValToNative, xdr} from '@stellar/stellar-sdk'

// Veil v1 stores both factory and auction state under instance key 0u32.
export async function ledgerRead(server,target,method,key){
 const instance=method==='config'||method==='info'
 const account=method==='balance'
 const lookup=account
  ?xdr.LedgerKey.account(new xdr.LedgerKeyAccount({accountId:key.address().accountId()}))
  :instance?target.getFootprint():xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
   contract:new Address(target.contractId()).toScAddress(),key,
   durability:xdr.ContractDataDurability.persistent()
  }))
 const {entries}=await server.getLedgerEntries(lookup)
 if(!entries.length){
  if(method==='bid')return null
  if(method==='holding')return 0n
  throw Error(account?'Account not found on Stellar Testnet. Fund it with test XLM first.':'No active Testnet ledger entry for '+method+'.')
 }
 const data=entries[0].val
 if(account)return BigInt(data.account().balance().toString())
 const value=data.contractData().val()
 if(!instance)return scValToNative(value)
 const state=value.instance().storage()?.find(pair=>pair.key().switch().name==='scvU32'&&pair.key().u32()===0)
 if(!state)throw Error('Missing Veil contract state.')
 return scValToNative(state.val())
}

