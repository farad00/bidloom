# Bidloom

Bidloom is a token launchpad on Stellar Testnet. Creators can launch tokens, bidders can seal their bids, and traders can combine orders into a single swap.

- **Sealed bids** hide the number of lots until bidding closes. Bidders then reveal their amounts.
- **Pooled trades** combine four orders into one public swap with four individual payouts.
- **Zero-knowledge proofs** let anyone [verify trades and auction withdrawals](#verify-the-demo-without-a-wallet) in a browser without access to private bid backups.

The coordinator sees individual orders and bids in proof-backed rounds. Wallet addresses, deposits, totals, payouts and refunds are public.

## How to run

Use Node.js 24 and npm. The demo requires no environment variables or API keys. You can verify all 13 recorded proofs without a wallet.

### First-time setup

~~~powershell
git clone https://github.com/farad00/veil-fun-testnet.git
cd veil-fun-testnet
npm ci
npm ci --prefix privacy
~~~

### Start the demo

~~~powershell
npm run dev -- --strictPort
~~~

Open [Privacy](http://localhost:4193/#proof) or [browse launches](http://localhost:4193/#launches).

## Verify the demo without a wallet

### 1. Open Privacy

Under **Verify on this device**, you will see 10 pooled trade proofs and 3 auction proofs.

![Privacy shows ten pooled trade proofs and three auction proofs ready to check](docs/step-1.jpg)

### 2. Check the pooled trades

Select **Verify trade proofs**. Wait for **10 proofs verified**. This checks a pooled buy, a pooled sell and four payouts for each swap. Expand **Swap receipts** to inspect the recorded transactions.

<img src="docs/step-2.jpg" alt="Pooled trades after verification. Both swaps and all eight payouts match." width="500">

### 3. Check the auction

Select **Verify proofs** under **Auction withdrawals**. Look for **3 proofs verified**. Expand **Settlement and withdrawal receipts** and choose **Settlement** to inspect [ledger 6386264 on Stellar Expert](https://stellar.expert/explorer/testnet/tx/c6dca5f8851a997286e29f3c7a9dcba36e649f8f6d28b6782e4f31e8ede8aa59).

<img src="docs/step-3.jpg" alt="Auction verification result and links to settlement, bond returns and withdrawals" width="500">

## Run a new round

The local coordinator runs on Windows with PowerShell at `http://localhost:4193`. It uses Friendbot and test XLM.

- [Live demo](http://localhost:4193/#round/demo) runs a new pooled buy without a wallet. Wait for all four payouts and inspect the transaction links.
- [Private trade](http://localhost:4193/#round/pool) uses a funded Varial Testnet wallet in desktop Chrome. Prepare the round, register before the timer expires and claim after settlement. Three automated buyers join you. The deposit is 0.2 XLM. Unspent XLM is returned at claim.
- [Private bid](http://localhost:4193/#round/bid) requires a 100 XLM refundable bond plus fees and reserves. Choose lots, save the encrypted bid backup, confirm your bid password and sign in Varial. One automated bidder joins you.

Bidloom checks the saved file locally. If prompted, select the file you just downloaded. Keep the file and its password for withdrawal. The current tab can reuse the encrypted copy until you reload or close it. After that, choose **Restore bid from device**. Never enter a wallet recovery phrase or private key.

## Stellar Testnet contracts

- [Launch factory](https://stellar.expert/explorer/testnet/contract/CAIT2HJ3ZGXYCWSD2XXGQIYNMJLEIZC47TJ2UUAN6LZ4YFEFK32EXQB5)
- [VORB](https://stellar.expert/explorer/testnet/contract/CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5)

## Development

Run `npm run test:review` to build the browser verifier and run the proof tests.

- [web](web/) contains the frontend and browser verifier.
- [contract](contract/), [factory](factory/) and [fixture](fixture/) contain Soroban contracts.
- [privacy](privacy/) contains the local coordinator, circuits, development proving assets and recorded Testnet evidence.
- [tests](tests/) contains the application tests.
