import {rpc} from '@stellar/stellar-sdk'
import {recentSwaps} from './web/sync.mjs'
import orbit from './web/orbit.json' with {type:'json'}
try{const r=await recentSwaps(new rpc.Server('https://soroban-testnet.stellar.org',{timeout:12000}),orbit.sale,'CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD');console.log(r.start,r.sequence,r.trades.map(t=>[t.ledger,t.price,t.buy]))}catch(e){console.error(e.message.slice(0,200));process.exitCode=1}
