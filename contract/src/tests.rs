use super::*;
use soroban_sdk::testutils::{Address as _, Ledger};
#[test]
fn round() {
    let e = Env::default();
    e.mock_all_auths();
    let creator = Address::generate(&e);
    let alice = Address::generate(&e);
    let bob = Address::generate(&e);
    let x = e
        .register_stellar_asset_contract_v2(creator.clone())
        .address();
    let y = e
        .register_stellar_asset_contract_v2(creator.clone())
        .address();
    token::StellarAssetClient::new(&e, &y).mint(&creator, &SUPPLY);
    for a in [&alice, &bob, &creator] {
        token::StellarAssetClient::new(&e, &x).mint(a, &DEPOSIT);
    }
    let id = e.register(Auction, (&creator, &x, &y, 60u64, 0i128));
    let c = AuctionClient::new(&e, &id);
    let salt = BytesN::from_array(&e, &[9; 32]);
    for a in [&alice, &bob] {
        let h = e.as_contract(&id, || commitment(&e, a, 80, salt.clone()));
        c.seal(a, &h);
        assert!(c.try_seal(a, &h).is_err());
    }
    e.ledger().set_timestamp(c.info().close);
    assert!(c.try_reveal(&alice, &79, &salt).is_err());
    for a in [&alice, &bob] {
        c.reveal(a, &80, &salt);
    }
    e.ledger().set_timestamp(c.info().end);
    c.fund(&creator);
    c.claim(&alice);
    assert!(c.try_claim(&alice).is_err());
    assert_eq!(token::TokenClient::new(&e, &x).balance(&alice), 50 * UNIT);
    assert_eq!(
        token::TokenClient::new(&e, &y).balance(&alice),
        50_000_000 * UNIT
    );
    let before = c.info();
    c.swap(&alice, &true, &UNIT, &1, &before.expiry);
    let after = c.info();
    assert!(after.x * after.y >= before.x * before.y);
    c.claim(&bob);
    assert_eq!(token::TokenClient::new(&e, &x).balance(&id), after.x);
    assert_eq!(token::TokenClient::new(&e, &y).balance(&id), after.y);
}
#[test]
fn missed_reveal_refunds_without_creator() {
    let e = Env::default();
    e.mock_all_auths();
    let creator = Address::generate(&e);
    let bidder = Address::generate(&e);
    let x = e
        .register_stellar_asset_contract_v2(creator.clone())
        .address();
    let y = e
        .register_stellar_asset_contract_v2(creator.clone())
        .address();
    token::StellarAssetClient::new(&e, &y).mint(&creator, &SUPPLY);
    token::StellarAssetClient::new(&e, &x).mint(&bidder, &DEPOSIT);
    let id = e.register(Auction, (&creator, &x, &y, 60u64, 0i128));
    let c = AuctionClient::new(&e, &id);
    c.seal(&bidder, &BytesN::from_array(&e, &[1; 32]));
    assert!(c.try_cancel().is_err());
    e.ledger().set_timestamp(c.info().end);
    c.cancel();
    c.claim(&bidder);
    assert_eq!(token::TokenClient::new(&e, &x).balance(&bidder), DEPOSIT);
    assert!(c.try_claim(&bidder).is_err());
    c.recover();
    assert!(c.try_recover().is_err());
    assert_eq!(token::TokenClient::new(&e, &y).balance(&creator), SUPPLY);
}

#[test]
fn instant_liquidity_and_first_purchase() {
    let e = Env::default();
    e.mock_all_auths();
    let creator = Address::generate(&e);
    let x = e
        .register_stellar_asset_contract_v2(creator.clone())
        .address();
    let y = e
        .register_stellar_asset_contract_v2(creator.clone())
        .address();
    token::StellarAssetClient::new(&e, &y).mint(&creator, &SUPPLY);
    token::StellarAssetClient::new(&e, &x).mint(&creator, &(120 * UNIT));
    let id = e.register(Auction, (&creator, &x, &y, 60u64, 20 * UNIT));
    let c = AuctionClient::new(&e, &id);
    let s = c.info();
    assert_eq!(s.state, 1);
    assert_eq!(s.x, 120 * UNIT);
    assert_eq!(s.y, SUPPLY - out(DEPOSIT, SUPPLY, 20 * UNIT));
    assert_eq!(token::TokenClient::new(&e, &x).balance(&id), s.x);
    assert_eq!(
        token::TokenClient::new(&e, &y).balance(&creator),
        SUPPLY - s.y
    );
    assert!(c
        .try_seal(&creator, &BytesN::from_array(&e, &[0; 32]))
        .is_err());
}

#[test]
fn revealed_bids_refund_at_funding_expiry() {
    let e = Env::default();
    e.mock_all_auths();
    let creator = Address::generate(&e);
    let bidder = Address::generate(&e);
    let x = e
        .register_stellar_asset_contract_v2(creator.clone())
        .address();
    let y = e
        .register_stellar_asset_contract_v2(creator.clone())
        .address();
    token::StellarAssetClient::new(&e, &y).mint(&creator, &SUPPLY);
    token::StellarAssetClient::new(&e, &x).mint(&bidder, &DEPOSIT);
    token::StellarAssetClient::new(&e, &x).mint(&creator, &DEPOSIT);
    let id = e.register(Auction, (&creator, &x, &y, 60u64, 0i128));
    let c = AuctionClient::new(&e, &id);
    let salt = BytesN::from_array(&e, &[5; 32]);
    let h = e.as_contract(&id, || commitment(&e, &bidder, 25, salt.clone()));
    c.seal(&bidder, &h);
    let schedule = c.info();
    e.ledger().set_timestamp(schedule.close);
    c.reveal(&bidder, &25, &salt);
    e.ledger().set_timestamp(schedule.expiry - 1);
    assert!(c.try_cancel().is_err());
    assert!(c.try_claim(&bidder).is_err());
    e.ledger().set_timestamp(schedule.expiry);
    assert!(c.try_fund(&creator).is_err());
    c.cancel();
    c.claim(&bidder);
    assert_eq!(token::TokenClient::new(&e, &x).balance(&bidder), DEPOSIT);
    assert_eq!(token::TokenClient::new(&e, &y).balance(&bidder), 0);
}

// Shared with tests/sdk.mjs. The native asset ID is only an XDR fixture.
#[test]
fn matches_browser_commitment() {
    let e = Env::default();
    let sale = Address::from_str(
        &e,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
    let who = Address::from_str(
        &e,
        "GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR",
    );
    let salt = BytesN::from_array(&e, &[9; 32]);
    let expected = [
        0xad, 0x9c, 0x16, 0xba, 0xf1, 0xcb, 0x66, 0x45, 0xec, 0x1b, 0xb1, 0xb5, 0x1a, 0xed, 0x5e,
        0xfa, 0x10, 0x1e, 0xdf, 0xdd, 0x43, 0x52, 0x92, 0xec, 0x5a, 0x35, 0x03, 0xf7, 0xbf, 0x42,
        0x9c, 0xc6,
    ];
    assert_eq!(
        commitment_for(&e, &sale, &who, 80, salt).to_array(),
        expected
    );
}
