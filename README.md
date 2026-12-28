# Veil.fun on Stellar Testnet

Veil.fun lets token creators run launches and lets traders check how orders settled. The proof explorer checks signed Stellar transaction records and zero-knowledge proofs in the browser. No wallet or funds are required for review.

## How to run

[Download the full source](./Veil-source.zip) or clone this repository and extract Veil-source.zip. The files at the repository root serve the compiled demo. The archive contains the editable JavaScript, Rust contracts, Circom circuits, tests, public proving assets and transaction fixtures.

From the extracted source directory, use Node.js 22.12+ or 24 and npm. No environment variables, private keys or operator service are needed for the explorer.

For an immediate preview of the included build, run `node demo.mjs` and open http://127.0.0.1:4197/#proof. This uses only Node.js. Stop with Ctrl+C before rebuilding.

To rebuild from source, run

~~~sh
npm install
npm run preview:review
~~~

Open http://localhost:4197/#proof if the browser does not open automatically. If a platform-specific Vite binary is missing, run npm install in a fresh extraction without the Windows-generated package-lock.json.

## What to verify

1. Choose **Verify trade proofs**. Four orders were pooled in each direction. Check both swaps and all eight payouts against the recorded proofs.
2. In the VCLM panel choose **Verify proofs** for a separate auction settlement and two withdrawals. The live network check is separate from historical verification.
3. Open **Pairs** and select Veil Orbit to inspect reserves. **Analytics** shows indexed activity. Live reads depend on Stellar Testnet availability and contract retention.

[Hosted explorer](https://farad00.github.io/veil-fun-testnet/#proof) · [Factory](https://stellar.expert/explorer/testnet/contract/CAIT2HJ3ZGXYCWSD2XXGQIYNMJLEIZC47TJ2UUAN6LZ4YFEFK32EXQB5) · [Pooled buy](https://stellar.expert/explorer/testnet/tx/c818f942bb1e69b4ab92537de753b34f66bf4e6737a388f1d63044656120c621) · [Pooled sell](https://stellar.expert/explorer/testnet/tx/27f0bee9131a3a821256b413e68569a91573b4e91456f1c944f62d05bf93a71d) · [VCLM settlement](https://stellar.expert/explorer/testnet/tx/c6dca5f8851a997286e29f3c7a9dcba36e649f8f6d28b6782e4f31e8ede8aa59)

## Source and tests

- web/reviewer.mjs starts the read-only explorer. Run npm run build:review to bundle and check it.
- npm run dev starts the separate Testnet wallet interface. Wallet actions require a supported Testnet wallet. Historical private invitations are disabled in this distribution.
- contract, factory and fixture contain the launch, factory and test token contracts. privacy/src and privacy/*.circom contain the proof-backed experiments. See privacy/README.md for development details.
- npm run test:review verifies the explorer release, receipts, pooled trades and withdrawals. npm test and npm run test:sdk check the client and SDK. Additional development tests need generated circuits or a populated Vite dependency cache.

## Limits

Standard sealed launches reveal bids later. The proof-backed auction and pooled swaps are separate Testnet experiments. The coordinator knows individual orders. Wallets, totals, refunds and payouts are public, and refunds may reveal sizes. The proving setup is for development only. Do not use real funds. Private orders, coordinator state, credentials and signing material are excluded.
