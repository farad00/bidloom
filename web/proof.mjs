import {tradePanel} from './trade-panel.mjs'
import {claimsPanel} from './claims.mjs'
import {Contract,Networks,TransactionBuilder,Address,scValToNative} from '@stellar/stellar-sdk'
import {ledgerRead} from './ledger.mjs'
import archive from '../privacy/fixtures/testnet-settlement.json' with {type:'json'}
import escrow from '../privacy/fixtures/testnet-escrow.json' with {type:'json'}

const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
const explorer='https://stellar.expert/explorer/testnet/'
const labels={deploy:'Contract deployed',bid0:'First bid committed',bid1:'Second bid committed',settle:'Proof accepted'}
function requireMatch(ok){
 if(!ok)throw Error('Records disagree. Check the transaction links before relying on this result.')
}
export function checkedReceipts(data=archive){
 requireMatch(data.network===Networks.TESTNET && data.sale===archive.sale)
 const signed={}
 for(const name of Object.keys(labels)){
  const r=data.receipts[name]
  const tx=TransactionBuilder.fromXDR(r.envelope,Networks.TESTNET)
  requireMatch(hex(tx.hash())===archive.receipts[name].hash && r.hash===hex(tx.hash()) && tx.operations.length===1)
  signed[name]=tx
 }
 const [first,second,close,expiry]=signed.deploy.operations[0].func.createContractV2().constructorArgs().map(v=>scValToNative(v))
 const bidders=[first,second]
 function invocation(tx,method){
  const call=tx.operations[0].func.invokeContract()
  requireMatch(Address.fromScAddress(call.contractAddress()).toString()===archive.sale && call.functionName().toString()===method)
  return call.args().map(v=>scValToNative(v))
 }
 const bids=bidders.map((who,i)=>{
  const tx=signed['bid'+i]
  const [slot,bid]=invocation(tx,'register_bid')
  requireMatch(tx.source===who && slot===i && bid.length===32)
  return hex(bid)
 })
 const [,a,b,raised]=invocation(signed.settle,'settle')
 return {bidders,bids,notes:[hex(a),hex(b)],raised,close,expiry}
}
export async function verifyRound(server){
 const expected=checkedReceipts()
 const [network,code,state]=await Promise.all([server.getNetwork(),server.getContractWasmByContractId(archive.sale),ledgerRead(server,new Contract(archive.sale),'info')])
 requireMatch(network.passphrase===Networks.TESTNET && hex(new Uint8Array(await crypto.subtle.digest('SHA-256',code)))===archive.wasm)
 requireMatch(!state.cancelled && state.raised===expected.raised && state.close===expected.close && state.expiry===expected.expiry)
 requireMatch(state.bidders.length===2 && state.bids.length===2 && state.notes.length===2)
 for(const i of [0,1])requireMatch(state.bidders[i]===expected.bidders[i] && hex(state.bids[i])===expected.bids[i] && hex(state.notes[i])===expected.notes[i])
 return expected
}
export async function proofPage(root,child,server,note){
 root.classList.add('proofBody')
 const overview=child(root,'section',null,'privacyMap')
 child(overview,'h3','Who can see what?')
 for(const [label,description,path] of [
  ['Hidden on-chain','Individual pooled orders and sealed allocations.','M4 5l16 14M9 5a12 12 0 0113 7l-3 4M5 8l-3 4q6 10 15 6M9 10a3 3 0 004 5'],
  ['Known to the coordinator','Individual orders and the bids used to generate proofs.','M16 8a4 4 0 11-8 0 4 4 0 018 0M4 21v-2q0-5 8-5t8 5v2'],
  ['Visible to everyone','Wallets, totals, payouts and refunds. Refunds can reveal order sizes.','M2 12Q12 -2 22 12Q12 26 2 12ZM15 12a3 3 0 11-6 0 3 3 0 016 0']
 ]){
  const card=child(overview,'div',null,'visibilityCard')
  child(card,'span',null).innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="'+path+'"/></svg>'
  child(card,'b',label)
  child(card,'p',description)
 }
 child(overview,'small','Standard auctions publish bid sizes at reveal.')
 const headline=child(root,'div',null,'proofTitle')
 child(headline,'h3','Verify on this device')
 child(headline,'span','No wallet required')
 tradePanel(root,child)
 const claimCheck=claimsPanel(root,child,server)
 const archivePanel=child(root,'details',null,'proofArchive')
 child(archivePanel,'summary','Auction and escrow records')
 archivePanel.open=['#proof/escrow','#proof/allocation'].includes(globalThis.location?.hash)
 const title=child(archivePanel,'section',null,'volumePanel proofIntro')
 child(title,'small','ALLOCATION PROOF  /  GROTH16')
 child(title,'h3','Sealed auction')
 child(title,'p','The contract checked the allocation without publishing individual bid amounts. The local prover knew both bids. Wallet addresses and the total remain public.')
 const badge=child(title,'strong','Checking live contract…')
 const metrics=child(archivePanel,'div',null,'metrics')
 const expected=checkedReceipts()
 for(const [label,value] of [['Sealed bids',expected.bids.length],['Allocation records',expected.notes.length],['Nominal total',Number(expected.raised)/1e7+' XLM'],['Funds held','None']]){
  const item=child(metrics,'section',null)
  child(item,'span',label)
  child(item,'b',String(value))
 }
 const bonds=child(archivePanel,'section',null,'volumePanel proofLinks')
 bonds.id='escrowRecord'
 child(bonds,'h3','Escrow round · 200 test XLM returned')
 child(bonds,'p','In a separate round, two accounts each locked 100 test XLM. After proof verification, each received its full deposit back. Deposits and refunds are public. No tokens were distributed.')
 const panel=child(archivePanel,'section',null,'volumePanel proofLinks')
 panel.id='allocationRecord'
 child(panel,'h3','Original proof-only round')
 function link(label,url,detail,parent=panel){
  const a=child(parent,'a',null)
  a.href=explorer+url
  a.target='_blank'
  a.rel='noopener noreferrer'
  child(a,'span',label)
  child(a,'span',detail+' ↗')
 }
 for(const [name,label] of Object.entries({bid0:'First deposit',bid1:'Second deposit',settle:'Proof accepted',refund0:'First refund',refund1:'Second refund'})){
  const tx=escrow.receipts[name]
  link(label,'tx/'+tx.hash,'Ledger '+tx.ledger,bonds)
 }
 link('Escrow contract','contract/'+escrow.sale,escrow.sale.slice(0,6)+'…'+escrow.sale.slice(-5),bonds)
 for(const [name,label] of Object.entries(labels)){
  const tx=archive.receipts[name]
  link(label,'tx/'+tx.hash,'Ledger '+tx.ledger)
 }
 link('Auction contract','contract/'+archive.sale,archive.sale.slice(0,6)+'…'+archive.sale.slice(-5))
 child(archivePanel,'p','This development round recorded allocations only. No XLM or tokens changed hands in settlement. Standard sealed launches still use public reveals.')
 try{
  await Promise.all([verifyRound(server),claimCheck])
  badge.textContent='Live contract and allocations match the receipts'
  badge.className='matched'
  note('Live auction records match. Use the buttons below to check the recorded proofs.')
 }catch(e){
  badge.textContent='Archived receipts only · Live check failed'
  note(e.message?.startsWith('Records disagree')?e.message:'Live auction check unavailable. Recorded proofs can still be verified here.')
 }
}

