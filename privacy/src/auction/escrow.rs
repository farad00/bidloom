use super::*;
use soroban_sdk::token;

// Refundable participation bond. Settlement never pays a seller in this build.
pub(super) const XLM: &str = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
pub(super) const BOND: i128 = 1_000_000_000;

#[contracttype]
#[derive(Clone)]
pub struct Escrow {
    pub asset: Address,
    pub amount: i128,
    pub returned: Vec<bool>,
}

pub(super) fn save(e: &Env, state: &Escrow) {
    e.storage().instance().set(&1u32, state);
}

pub(super) fn lock(e: &Env, bidder: &Address) {
    let state = Auction::escrow(e.clone());
    token::Client::new(e, &state.asset).transfer(bidder, &e.current_contract_address(), &BOND);
}

#[cfg(not(feature="claims"))]
#[contractimpl]
impl Auction {
    pub fn __constructor(e: Env, first: Address, second: Address, close: u64, expiry: u64, asset: Address) {
        let id = e.current_contract_address();
        assert!(first != id && second != id && asset == Address::from_str(&e, XLM));
        initialize(e.clone(), first, second, close, expiry);
        save(&e, &Escrow { asset, amount: BOND, returned: vec![&e, false, false] });
    }

}

#[contractimpl]
impl Auction {
    pub fn escrow(e: Env) -> Escrow {
        e.storage().instance().get(&1u32).unwrap()
    }

    // Anyone can pay the fee, but only the original depositor can receive funds.
    pub fn refund(e: Env, slot: u32) {
        let r = Self::info(e.clone());
        assert!(slot < 2 && r.bids.get(slot).unwrap().is_some());
        let mut state = Self::escrow(e.clone());
        assert!(!state.returned.get(slot).unwrap());
        if !r.cancelled && r.notes.is_empty() {
            Self::cancel(e.clone());
        }
        state.returned.set(slot, true);
        save(&e, &state);
        token::Client::new(&e, &state.asset).transfer(
            &e.current_contract_address(), &r.bidders.get(slot).unwrap(), &BOND,
        );
    }
}

#[cfg(all(test,not(feature="claims")))]
mod tests {
    extern crate std;
    use super::*;
    use soroban_sdk::{testutils::Ledger, xdr, TryIntoVal};
    use std::rc::Rc;
    const RESERVE: i128 = 50_000_000;

    fn fund(e: &Env, who: &str, extra: i128) {
        let account_id: xdr::AccountId = who.parse().unwrap();
        let key = Rc::new(xdr::LedgerKey::Account(xdr::LedgerKeyAccount {account_id: account_id.clone()}));
        let entry = Rc::new(xdr::LedgerEntry {
            data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
                account_id, balance: (RESERVE + extra) as i64, flags: 0,
                home_domain: Default::default(), inflation_dest: None, num_sub_entries: 0,
                seq_num: xdr::SequenceNumber(0), thresholds: xdr::Thresholds([1;4]),
                signers: xdr::VecM::default(), ext: xdr::AccountEntryExt::V0,
            }),
            last_modified_ledger_seq: 0, ext: xdr::LedgerEntryExt::V0,
        });
        e.host().add_ledger_entry(&key, &entry, None).unwrap();
    }
    const SALE: &str = "CBQGVJ763SMY3GTB2CDPYVFQ43BIJ2CNWA4PCCTZII4GHA7JTGEPAMA5";
    const FIRST: &str = "GCDSOM2ROMD4FO2KKPTYEL2VXYNZSDDAJLUWTCTURQ24LDB5LUSH2OFG";
    const SECOND: &str = "GB2IOAXYXGYGCDDWOEPOYV2WJD76ZSGGDPH2ZQXEAUEWNYY32IGVN3BQ";

    fn setup(e: &Env) -> (Address, Address, Address, Address) {
        e.ledger().set_network_id(TESTNET);
        e.ledger().set_timestamp(1);
        let create = xdr::HostFunction::CreateContract(xdr::CreateContractArgs {
            contract_id_preimage: xdr::ContractIdPreimage::Asset(xdr::Asset::Native),
            executable: xdr::ContractExecutable::StellarAsset,
        });
        let asset: Address = e.host().invoke_function(create).unwrap().try_into_val(e).unwrap();
        assert_eq!(asset, Address::from_str(e,XLM));
        let id = Address::from_str(e, SALE);
        let a = Address::from_str(e, FIRST);
        let b = Address::from_str(e, SECOND);
        let args = (a.clone(), b.clone(), 100u64, 200u64, asset.clone());
        if let Some(path) = std::env::var_os("VEIL_ESCROW_WASM") {
            let wasm = std::fs::read(path).unwrap();
            e.register_at(&id, wasm.as_slice(), args);
        } else {
            e.register_at(&id, Auction, args);
        }
        (id, asset, a, b)
    }

    fn packet(e: &Env) -> (Proof, [BytesN<32>; 4]) {
        let data = include_bytes!("../../fixtures/testnet-settlement.bin");
        assert_eq!(&data[..960], KEY);
        let mut bytes = &data[960..];
        let proof = Proof { a: take(e,&mut bytes), b: take(e,&mut bytes), c: take(e,&mut bytes) };
        (proof, core::array::from_fn(|_| take(e,&mut bytes)))
    }

    #[test]
    fn only_authorized_deposits_and_no_double_charge() {
        let e = Env::default();
        let (id, asset, a, _) = setup(&e);
        let c = AuctionClient::new(&e, &id);
        let t = token::Client::new(&e, &asset);
        let (_, w) = packet(&e);
        fund(&e, FIRST, 2 * BOND);
        assert!(c.try_register_bid(&0, &w[0]).is_err());
        assert_eq!(t.balance(&id), 0);
        e.mock_all_auths();
        assert!(c.try_register_bid(&0, &BytesN::from_array(&e, &[0; 32])).is_err());
        assert_eq!(t.balance(&a), RESERVE + 2 * BOND);
        c.register_bid(&0, &w[0]);
        assert!(c.try_register_bid(&0, &w[1]).is_err());
        assert_eq!(t.balance(&a), RESERVE + BOND);
        assert_eq!(t.balance(&id), BOND);
        assert_eq!(c.info().bids.get(0).unwrap().unwrap(), w[0]);
        e.ledger().set_timestamp(100);
        c.cancel();
        assert!(c.try_refund(&2).is_err());
        c.refund(&0);
        assert_eq!(t.balance(&a), RESERVE + 2 * BOND);
        assert_eq!(t.balance(&id), 0);
    }

    #[test]
    fn failed_deposit_and_incomplete_refund() {
        let e = Env::default();
        let (id, asset, a, b) = setup(&e);
        let c = AuctionClient::new(&e,&id);
        let t = token::Client::new(&e,&asset);
        let (_, w) = packet(&e);
        e.mock_all_auths();
        fund(&e,FIRST,BOND);
        fund(&e,SECOND,0);
        assert!(c.try_register_bid(&1,&w[1]).is_err());
        assert!(c.info().bids.get(1).unwrap().is_none());
        c.register_bid(&0,&w[0]);
        assert_eq!(e.auths()[0].0,a);
        assert_eq!(t.balance(&id),BOND);
        assert!(c.try_refund(&0).is_err());
        e.ledger().set_timestamp(100);
        assert!(c.try_refund(&1).is_err());
        c.refund(&0);
        assert!(c.info().cancelled);
        assert_eq!(t.balance(&a)-RESERVE,BOND);
        assert_eq!(t.balance(&b)-RESERVE,0);
        assert_eq!(t.balance(&id),0);
        assert!(c.try_refund(&0).is_err());
    }

    #[test]
    fn timeout_and_verified_settlement() {
        for settle in [false,true] {
            let e = Env::default();
            let (id, asset, a, b) = setup(&e);
            let c = AuctionClient::new(&e,&id);
            let t = token::Client::new(&e,&asset);
            let (proof,w) = packet(&e);
            fund(&e,FIRST,BOND);
            fund(&e,SECOND,BOND);
            e.mock_all_auths();
            c.register_bid(&0,&w[0]);
            c.register_bid(&1,&w[1]);
            assert_eq!(t.balance(&id),2*BOND);
            e.ledger().set_timestamp(100);
            assert!(c.try_refund(&1).is_err());
            assert!(c.try_settle(&proof,&w[3],&w[2],&1_000_000_000).is_err());
            assert_eq!(t.balance(&id),2*BOND);
            if settle {
                c.settle(&proof,&w[2],&w[3],&1_000_000_000);
            } else {
                e.ledger().set_timestamp(200);
            }
            e.mock_auths(&[]);
            c.refund(&1);
            assert_eq!(c.info().cancelled,!settle);
            assert!(c.try_refund(&1).is_err());
            assert_eq!(t.balance(&b)-RESERVE,BOND);
            assert_eq!(t.balance(&a)-RESERVE,0);
            c.refund(&0);
            assert_eq!(t.balance(&a)-RESERVE,BOND);
            assert_eq!(t.balance(&id),0);
            assert!(c.escrow().returned.iter().all(|x|x));
        }
    }
}


