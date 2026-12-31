import './web/factory.js'
import {Asset,Contract,Networks,rpc} from '@stellar/stellar-sdk'
import {ledgerRead} from './web/ledger.mjs'
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:10000})
try{
 const network=await server.getNetwork()
 if(network.passphrase!==Networks.TESTNET)throw Error('Unexpected network')
 const factory=new Contract(globalThis.VEIL_FACTORY)
 const cfg=await ledgerRead(server,factory,'config')
 if(cfg.payment!==Asset.native().contractId(Networks.TESTNET))throw Error('Unexpected payment asset')
 console.log(new Date().toISOString(),'Stellar Testnet',factory.contractId(),'launches',cfg.count)
}catch(err){console.error('Testnet read failed',err.message);process.exitCode=1}
