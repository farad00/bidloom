import { test } from 'node:test'
import assert from 'node:assert/strict'
import freighter from '@stellar/freighter-api'
import { Account, Address, Asset, Contract, Keypair, Networks, TransactionBuilder, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk'
import { commitment } from '../web/math.mjs'

test('Freighter exposes the wallet operations used by the app', () => {
  for (const method of ['requestAccess', 'getNetworkDetails', 'getAddress', 'signTransaction'])
    assert.equal(typeof freighter[method], 'function')
})

test('Testnet XDR commitment and signed seal round trip offline', async () => {
  const networkPassphrase = Networks.TESTNET
  const contract = new Contract(Asset.native().contractId(networkPassphrase))
  const signer = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1))
  const bidder = new Address(signer.publicKey()).toScVal()
  const salt = new Uint8Array(32).fill(9)
  const hash = Buffer.from(await commitment(new Address(contract.contractId()).toScVal().toXDR(), bidder.toXDR(), 80, salt))
  assert.equal(hash.toString('hex'), 'ad9c16baf1cb6645ec1bb1b51aed5efa101edfdd435292ec5a3503f7bf429cc6')
  const tx = new TransactionBuilder(new Account(signer.publicKey(), '1'), {fee:'1000', networkPassphrase})
    .addOperation(contract.call('seal', bidder, xdr.ScVal.scvBytes(hash))).setTimeout(120).build()
  tx.sign(signer)
  const restored = TransactionBuilder.fromXDR(tx.toXDR(), networkPassphrase)
  assert.deepEqual(restored.hash(), tx.hash())
  const args = restored.operations[0].func.invokeContract().args()
  assert.equal(args.length, 2)
  assert.equal(scValToNative(args[0]), signer.publicKey())
  assert.deepEqual(scValToNative(args[1]), hash)
})

test('SDK preserves launch and auction argument types', () => {
  for(const [type, input] of [['u64',600n],['i128',200000000n],['u32',80],['bool',true],['string','Orbit']])
    assert.equal(scValToNative(nativeToScVal(input,{type})), input)
})
import {ledgerRead} from '../web/ledger.mjs'
test('Veil instance state decodes from binary Stellar ledger data',async()=>{
 const id=Asset.native().contractId(Networks.TESTNET)
 const contract=new Contract(id)
 const state=xdr.ScVal.scvMap([
  new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol('count'),val:xdr.ScVal.scvU32(42)}),
  new xdr.ScMapEntry({key:xdr.ScVal.scvSymbol('payment'),val:new Address(id).toScVal()})
 ])
 const value=xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({
  executable:xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32)),
  storage:[new xdr.ScMapEntry({key:xdr.ScVal.scvU32(0),val:state})]
 }))
 const entry=xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
  ext:new xdr.ExtensionPoint(0),contract:new Address(id).toScAddress(),
  key:xdr.ScVal.scvLedgerKeyContractInstance(),durability:xdr.ContractDataDurability.persistent(),val:value
 }))
 const server={async getLedgerEntries(key){
  assert.deepEqual(key.toXDR(),contract.getFootprint().toXDR())
  return {entries:[{val:xdr.LedgerEntryData.fromXDR(entry.toXDR())}]}
 }}
 const cfg=await ledgerRead(server,contract,'config')
 assert.equal(cfg.payment,id)
 assert.equal(cfg.count,42)
})
test('only a missing bid can return null on an empty ledger response',async()=>{
 const contract=new Contract(Asset.native().contractId(Networks.TESTNET))
 const key=new Address(Keypair.random().publicKey()).toScVal()
 const server={async getLedgerEntries(k){k.toXDR();return {entries:[]}}}
 assert.equal(await ledgerRead(server,contract,'bid',key),null)
 await assert.rejects(ledgerRead(server,contract,'listing',xdr.ScVal.scvU32(0)),/No active/)
 await assert.rejects(ledgerRead(server,contract,'balance',key),/Account not found/)
})
import {savedSwaps,mergeTrades} from '../web/history.mjs'
import archive from '../web/verified.json' with {type:'json'}
test('verified VORB archive is bound to the sale and asset, with newest swap first',()=>{
 const {id,asset}=archive
 assert.equal(savedSwaps(id,'other').length,0)
 assert.equal(savedSwaps('other',asset).length,0)
 const trades=savedSwaps(id,asset)
 assert.equal(trades.length,3)
 assert.equal(trades[0].tokens,44321508196373n)
 assert.equal(trades[0].xlm,10000000n)
 assert.equal(trades[0].price,2261809n)
 assert.deepEqual(mergeTrades([trades[1]],trades),trades)
})
import {advance,serialize,unpack} from '../web/history.mjs'
import snapshot from '../web/swap-index.json' with {type:'json'}
test('reopening a saved market preserves exact amounts and cursor',()=>{
 const index=snapshot.sales[archive.id]
 const restored=unpack(JSON.parse(serialize(index)),archive.id,archive.asset)
 assert.equal(restored.through,index.through)
 assert.equal(restored.trades.find(t=>t.ledger===6305593).tokens,44321508196373n)
 assert.equal(unpack(index,archive.id,'other'),null)
})
test('history advances only across successful ranges and resumes at the gap',async()=>{
 const index=unpack(snapshot.sales[archive.id],archive.id,archive.asset)
 let latest=index
 const api={getEvents:async({startLedger,endLedger})=>{
  if(startLedger>index.through+1)throw Error('range unavailable')
  return {events:[],latestLedger:endLedger}
 }}
 await assert.rejects(advance(api,index,index.through+3000,p=>{latest=p}),/range unavailable/)
 assert.equal(latest.through,index.through+2500)
 const next=await advance({getEvents:async({startLedger,endLedger})=>{
  assert.equal(startLedger,latest.through+1)
  return {events:[],latestLedger:endLedger}
 }},latest,index.through+3000)
 assert.equal(next.through,index.through+3000)
 assert.deepEqual(next.trades,index.trades)
})
import {verifyBids} from '../web/evidence.mjs'
import evidence from '../web/auction-evidence.json' with {type:'json'}
test('VORB sealed commitments match the archived Testnet reveals',async()=>{
 const bids=await verifyBids()
 assert.deepEqual(bids.map(b=>b.lots),[80,80])
 assert.notEqual(bids[0].commitment,bids[1].commitment)
 await assert.rejects(verifyBids({...evidence,[bids[0].seal]:evidence[bids[1].seal]}),/mismatch/)
})
