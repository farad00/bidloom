# Bidloom

A Stellar Testnet launchpad for sealed bids and pooled token purchases. The public site runs from GitHub Pages. The local coordinator runs fresh privacy rounds on Windows.

## Review the Testnet demo

1. Open [Privacy](https://farad00.github.io/veil-fun-testnet/#proof). Use the trade and auction verification buttons to check the archived results without a wallet.
2. Open [Pooled buy receipts](https://farad00.github.io/veil-fun-testnet/#round/demo). Follow four deposits, [one 0.5 XLM swap](https://stellar.expert/explorer/testnet/tx/814c61561a20f42da78333d590ff2646f492ea458693b3380c24faa800506766) and four payouts. This is a separate recorded round with four automated accounts.
3. Open [Explore](https://farad00.github.io/veil-fun-testnet/#launches) to browse launches. Ordinary swaps are public.

[Download the full source](./Veil-source.zip). The archive contains the frontend, coordinator, Soroban contracts, circuits, development proving assets and tests. The top-level JavaScript files serve the public site.

## Run a fresh round

Extract the archive on Windows with Node 24 and Windows PowerShell. Run these commands from the extracted folder.

~~~powershell
npm ci
npm install --prefix privacy
npm run dev -- --strictPort
~~~

Keep the terminal open. Use localhost on port 4193. Network access to Stellar Testnet and Friendbot is required. Test XLM only.

- [Live demo](http://localhost:4193/#round/demo) runs a new pooled buy without a wallet. Wait for all four payouts and inspect the transaction links.
- [Private trade](http://localhost:4193/#round/pool) uses a funded Varial Testnet wallet in desktop Chrome. Prepare the round, register before the timer expires and claim after settlement. Three automated buyers join you. The deposit is 0.2 XLM. Unspent XLM is returned at claim.
- [Private bid](http://localhost:4193/#round/bid) requires a 100 XLM refundable bond plus fees and reserves. Prepare the auction, choose lots, save and reselect the encrypted backup, sign and confirm delivery. Keep the password and backup for withdrawal. One automated bidder joins you.

Run `npm run test:review` for the review build and proof tests. Keep generated sessions and wallet backups private. The original invitation is disabled in this distribution.

## What stays private

Individual orders are combined for execution. The coordinator sees individual inputs. Wallet addresses, totals, payouts and refunds are public and may reveal amounts. Automated participants provide no anonymity against the coordinator. Ordinary sealed bids become public at reveal. This prototype uses development proof keys and has no mainnet deployment.

## Stellar Testnet contracts

- [Launch factory](https://stellar.expert/explorer/testnet/contract/CAIT2HJ3ZGXYCWSD2XXGQIYNMJLEIZC47TJ2UUAN6LZ4YFEFK32EXQB5)
- [VORB](https://stellar.expert/explorer/testnet/contract/CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5)
