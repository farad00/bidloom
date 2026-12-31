import {readFileSync, writeFileSync} from 'node:fs'
import {createHash, randomBytes} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {Account, Address, Asset, Contract, Keypair, Networks, Operation, TransactionBuilder, rpc, scValToNative, xdr} from '@stellar/stellar-sdk'

const networkPassphrase = Networks.TESTNET
const server = new rpc.Server('https://soroban-testnet.stellar.org')
const signer = Keypair.random()
const source = signer.publicKey()
const native = Asset.native().contractId(networkPassphrase)
const files = ['fixture/target/wasm32v1-none/release/veil_fixture.wasm',
  'contract/target/wasm32v1-none/release/veil_sale.wasm',
  'factory/target/wasm32v1-none/release/veil_factory.wasm']
const modules = files.map(path => {
  const wasm = readFileSync(path)
  if (!WebAssembly.validate(wasm)) throw Error('Invalid WASM '+path)
  return {hash:createHash('sha256').update(wasm).digest(),op:Operation.uploadContractWasm({wasm})}
})
const create = Operation.createCustomContract({
  address:new Address(source), salt:randomBytes(32), wasmHash:modules[2].hash,
  constructorArgs:[new Address(native).toScVal(),...modules.slice(0,2).map(m=>xdr.ScVal.scvBytes(m.hash))]
})
function build(account,op) {
  return new TransactionBuilder(account,{fee:'1000',networkPassphrase}).addOperation(op).setTimeout(180).build()
}
async function submit(op) {
  const tx=await server.prepareTransaction(build(await server.getAccount(source),op))
  tx.sign(signer)
  const hash=tx.hash().toString('hex')
  console.log('Testnet transaction',hash)
  const sent=await server.sendTransaction(tx)
  if(!['PENDING','DUPLICATE'].includes(sent.status)) throw Error('Submission returned '+sent.status)
  for(let i=0;i<60;i++){
    await wait(2000)
    const result=await server.getTransaction(hash)
    if(result.status==='SUCCESS')return scValToNative(result.returnValue)
    if(result.status==='FAILED')throw Error('Transaction failed '+hash)
  }
  throw Error('Confirmation pending. Check transaction before retrying '+hash)
}
async function deploy(){
  if(globalThis.VEIL_FACTORY)throw Error('Factory already configured. Refusing a duplicate deployment.')
  if((await server.getNetwork()).passphrase!==networkPassphrase)throw Error('Unexpected network')
  console.log('Requesting disposable Testnet funds for',source)
  const funded=await fetch('https://friendbot.stellar.org/?addr='+source,{signal:AbortSignal.timeout(60000)})
  if(!funded.ok)throw Error('Friendbot returned '+funded.status)
  for(const {op,hash} of modules){
    if(!hash.equals(Buffer.from(await submit(op))))throw Error('WASM hash mismatch')
  }
  const id=String(await submit(create))
  const factory=new Contract(id)
  console.log('Deployed Testnet factory',id)
  const result=await server.simulateTransaction(build(await server.getAccount(source),factory.call('config')))
  if(!rpc.Api.isSimulationSuccess(result)||!result.result)throw Error('Cannot read deployed factory')
  const config=scValToNative(result.result.retval)
  if(config.payment!==native || !modules[0].hash.equals(config.token) || !modules[1].hash.equals(config.auction))
    throw Error('Unexpected factory configuration')
  writeFileSync('web/factory.js',"globalThis.VEIL_FACTORY='"+id+"'\n")
  console.log('Verified and saved Testnet factory',id)
}
if(process.argv[2]==='--deploy-testnet'){
  await import('./web/factory.js')
  await deploy()
}else{
  for(const op of [...modules.map(m=>m.op),create]){
    const tx=build(new Account(source,'1'),op)
    tx.sign(signer)
    const decoded=TransactionBuilder.fromXDR(tx.toXDR(),networkPassphrase)
    if(!decoded.hash().equals(tx.hash()))throw Error('Transaction encoding mismatch')
  }
  console.log('All three WASM uploads and factory creation encoded and signed offline. Nothing sent.')
}
