# Bidloom privacy contracts

Bidloom uses Groth16 proofs to verify auction allocations, token withdrawals and pooled trades on Stellar Testnet. See the [browser walkthrough](../README.md#verify-the-demo-without-a-wallet) to check the recorded proofs.

## Auction settlement

Each bidder registers a commitment tied to the network, contract, slot and wallet address. The [allocation circuit](batch.circom) checks two committed bids of 1 to 100 lots each. It calculates proportional allocations and commits to each result. The contract accepts one valid settlement after bidding closes and before expiry.

The escrow contract locks a refundable bond of 100 test XLM per bidder. The original bidder can recover the bond after settlement, after bidding closes with an empty slot, or at expiry. The bond is separate from the token allocation.

## Withdrawals

The sponsor funds the token inventory. Each bidder uses an encrypted backup and password to recover their allocation. The [withdrawal circuit](withdraw.circom) binds the allocation, bidder, amount requested and previous withdrawal total. The contract updates the total after each withdrawal to prevent reuse of the same proof.

The [VCLM settlement](https://stellar.expert/explorer/testnet/tx/c6dca5f8851a997286e29f3c7a9dcba36e649f8f6d28b6782e4f31e8ede8aa59) and two withdrawals are recorded in the [Testnet receipts](fixtures/testnet-claims.json).

## Pooled trades

The coordinator combines four orders into one swap. The browser checks the swap and each payout against the [trade receipts](../web/trade-receipts.json).

- [Order circuit](order.circom)
- [Pool circuit](pool.circom)
- [Redemption circuit](redeem.circom)

## Privacy model

The coordinator sees the inputs used to generate proofs. Wallet addresses, deposits, aggregate amounts, payouts and refunds are public. In a two-person auction, a bidder may be able to infer the other bid from the public total. The Testnet circuits use development proving keys from a single-contributor setup.

## Developer checks

Run these commands from the repository root after [installing dependencies](../README.md#how-to-run).

~~~powershell
npm run test:review
node --test privacy/bidder.test.mjs privacy/pool.test.mjs
~~~

The [Soroban crate](Cargo.toml) separates auction, escrow, claims and pool functionality through Cargo features. With Rust and Cargo installed, run the native auction tests with the following command.

~~~powershell
cargo test --locked --manifest-path privacy/Cargo.toml --lib --features auction
~~~

The [fixtures](fixtures/) include the verification keys and Testnet records. The VORB batch fixture uses historical public bids to test allocation arithmetic. The VCLM receipts cover the separate proof-backed auction.
