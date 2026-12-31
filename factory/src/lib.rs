#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, xdr::ToXdr, Address, BytesN, Env, String};

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub payment: Address,
    pub token: BytesN<32>,
    pub auction: BytesN<32>,
    pub count: u32,
}
#[contracttype]
#[derive(Clone)]
pub struct Listing {
    pub creator: Address,
    pub name: String,
    pub ticker: String,
    pub asset: Address,
    pub sale: Address,
    pub instant: bool,
}
#[contract]
pub struct Factory;
#[contractimpl]
impl Factory {
    pub fn __constructor(e: Env, payment: Address, token: BytesN<32>, auction: BytesN<32>) {
        let i = e.storage().instance();
        i.set(
            &0u32,
            &Config {
                payment,
                token,
                auction,
                count: 0,
            },
        );
        i.extend_ttl(100_000, 200_000);
    }
    pub fn config(e: Env) -> Config {
        e.storage().instance().get(&0u32).unwrap()
    }
    pub fn listing(e: Env, index: u32) -> Listing {
        e.storage().persistent().get(&index).unwrap()
    }
    pub fn launch(
        e: Env,
        creator: Address,
        name: String,
        ticker: String,
        window: u64,
        first: i128,
        nonce: BytesN<32>,
    ) -> Address {
        creator.require_auth();
        assert!((1..=48).contains(&name.len()) && (2..=10).contains(&ticker.len()));
        let mut chars = [0u8; 10];
        ticker.copy_into_slice(&mut chars[..ticker.len() as usize]);
        assert!(chars[..ticker.len() as usize]
            .iter()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()));
        let mut cfg = Self::config(e.clone());
        let salt = |kind: u32| -> BytesN<32> {
            e.crypto()
                .sha256(&(creator.clone(), nonce.clone(), kind).to_xdr(&e))
                .into()
        };
        let asset = e.deployer().with_current_contract(salt(0)).deploy_v2(
            cfg.token.clone(),
            (creator.clone(), name.clone(), ticker.clone()),
        );
        let sale = e.deployer().with_current_contract(salt(1)).deploy_v2(
            cfg.auction.clone(),
            (
                creator.clone(),
                cfg.payment.clone(),
                asset.clone(),
                window,
                first,
            ),
        );
        let p = e.storage().persistent();
        p.set(
            &cfg.count,
            &Listing {
                creator,
                name,
                ticker,
                asset,
                sale: sale.clone(),
                instant: first > 0,
            },
        );
        p.extend_ttl(&cfg.count, 100_000, 200_000);
        cfg.count += 1;
        e.storage().instance().set(&0u32, &cfg);
        e.storage().instance().extend_ttl(100_000, 200_000);
        sale
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{testutils::Address as _, token};
    const ASSET: &[u8] =
        include_bytes!("../../fixture/target/wasm32v1-none/release/veil_fixture.wasm");
    const SALE: &[u8] =
        include_bytes!("../../contract/target/wasm32v1-none/release/veil_sale.wasm");
    #[test]
    fn deploy_both_modes() {
        check_launches(false);
    }
    #[test]
    fn deploy_both_modes_from_factory_wasm() {
        check_launches(true);
    }
    fn check_launches(use_wasm: bool) {
        let e = Env::default();
        e.mock_all_auths();
        e.cost_estimate().budget().reset_unlimited();
        let a = Address::generate(&e);
        let x = e.register_stellar_asset_contract_v2(a.clone()).address();
        token::StellarAssetClient::new(&e, &x).mint(&a, &2_000_000_000);
        let token_hash = e.deployer().upload_contract_wasm(ASSET);
        let sale_hash = e.deployer().upload_contract_wasm(SALE);
        let args = (x.clone(), token_hash, sale_hash);
        let id = if use_wasm {
            let wasm: &[u8] = include_bytes!("../target/wasm32v1-none/release/veil_factory.wasm");
            e.register(wasm, args)
        } else {
            e.register(Factory, args)
        };
        let c = FactoryClient::new(&e, &id);
        for i in 0..2u32 {
            let first = if i == 0 { 0i128 } else { 200_000_000 };
            let name = String::from_str(&e, "Orbit");
            let symbol = String::from_str(&e, "ORB");
            let nonce = BytesN::from_array(&e, &[i as u8; 32]);
            let sale = c.launch(&a, &name, &symbol, &600, &first, &nonce);
            let row = c.listing(&i);
            assert_eq!(row.sale, sale);
            assert_eq!(row.instant, i > 0);
            assert_eq!(
                token::TokenClient::new(&e, &x).balance(&sale),
                if i == 0 { 0 } else { 1_200_000_000 }
            );
            let t = token::TokenClient::new(&e, &row.asset);
            assert_eq!(t.balance(&a) + t.balance(&sale), 10_000_000_000_000_000);
            assert_eq!(t.symbol(), symbol);
        }
        assert_eq!(c.config().count, 2);
    }
}
