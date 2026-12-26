# Veil.fun | Stellar Testnet

Veil is a Stellar launchpad with wallet-signed trading and a separate proof-backed auction. Judges can verify real Testnet settlement and withdrawals in the browser without funding a wallet.

## Reviewer walkthrough

1. Open the deployed site and choose Proof. Click Verify trade proofs to check the pooled buy, pooled sell and eight redemptions. Then choose Verify proofs in the VCLM section. The browser checks one settlement and two withdrawals. The transaction links open Stellar Expert. Live contract checks and historical proof checks have separate results.
2. Open Pairs and select Veil Orbit. The VORB/XLM page shows market history and pool reserves. Public swaps require a Testnet wallet.
3. Open Explore to see the factory listings. Standard sealed launches reveal bids later. The proof-backed auction uses a separate contract.

## Privacy boundaries

The auction prover knows both bids. Public data includes addresses, deposits, aggregate totals and amounts withdrawn. Only the operator's local preview handles encrypted invitation messages. The public demo has no access to bidder backups or coordinator credentials. Two four-order batches executed on Stellar Testnet with disposable accounts. The public interface verifies these receipts. The coordinator saw the orders and the public refunds can reveal individual sizes. The wallet trading form still executes ordinary public swaps. Ordinary swaps are public.

## Deployment

This repository serves the compiled demo from the root of the main branch. No environment variables, server processes, private keys or database are required. The site uses hash routes. Open [Proof](https://farad00.github.io/veil-fun-testnet/#proof) or the [VORB market](https://farad00.github.io/veil-fun-testnet/#launch/1).

Use these links to check the public records.

- [Launch factory](https://stellar.expert/explorer/testnet/contract/CAIT2HJ3ZGXYCWSD2XXGQIYNMJLEIZC47TJ2UUAN6LZ4YFEFK32EXQB5)
- [Veil Orbit](https://stellar.expert/explorer/testnet/contract/CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5)
- [VCLM settlement](https://stellar.expert/explorer/testnet/tx/c6dca5f8851a997286e29f3c7a9dcba36e649f8f6d28b6782e4f31e8ede8aa59)

