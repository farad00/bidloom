import {rpc} from '@stellar/stellar-sdk'
import assert from 'node:assert/strict'
import {settledBatch} from './web/batch-lookup.mjs'
import trades from './web/trade-receipts.json' with {type:'json'}
const server=new rpc.Server('https://soroban-testnet.stellar.org',{timeout:25000})
server.httpClient.defaults.adapter='fetch'
for(const receipt of trades){
 const {latestLedger,payment}=await settledBatch(server,receipt,receipt.accounts[1])
 assert.equal(payment.hash,receipt.redemptions[1].hash)

 const {payment:missing}=await settledBatch(server,receipt,'GAAOOVTYLI4NMRICB2NKFQXZ34FETVPZEANT2SFKMYQVMRMZCT3ZMX72')
 assert.equal(missing,null)
 console.log(receipt.swap.buy?'Buy':'Sell',latestLedger,'matched payout and unrelated wallet')
}

