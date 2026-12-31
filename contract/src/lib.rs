#![no_std]
use soroban_sdk::{
    contract, contractimpl, contracttype, token, xdr::ToXdr, Address, Bytes, BytesN, Env,
};

mod math;
use math::{cost, out, DEPOSIT, SUPPLY, UNIT};

#[contracttype]
#[derive(Clone)]
pub struct Sale {
    pub creator: Address,
    pub xlm: Address,
    pub asset: Address,
    pub close: u64,
    pub end: u64,
    pub expiry: u64,
    pub bids: u32,
    pub lots: i128,
    pub state: u32,
    pub x: i128,
    pub y: i128,
}
#[contracttype]
#[derive(Clone)]
pub struct Bid {
    pub hash: BytesN<32>,
    pub lots: u32,
    pub prefix: i128,
    pub claimed: bool,
}
#[contract]
pub struct Auction;

fn read(e: &Env) -> Sale {
    e.storage().instance().get(&0u32).unwrap()
}
fn write(e: &Env, s: &Sale) {
    let i = e.storage().instance();
    i.set(&0u32, s);
    i.extend_ttl(100_000, 200_000);
}
fn record(e: &Env, a: &Address, b: &Bid) {
    let p = e.storage().persistent();
    p.set(a, b);
    p.extend_ttl(a, 100_000, 200_000);
}
fn move_asset(e: &Env, token_id: &Address, from: &Address, to: &Address, n: i128) {
    if n > 0 {
        token::TokenClient::new(e, token_id).transfer(from, to, &n);
    }
}
fn commitment(e: &Env, a: &Address, n: u32, salt: BytesN<32>) -> BytesN<32> {
    commitment_for(e, &e.current_contract_address(), a, n, salt)
}
fn commitment_for(e: &Env, sale: &Address, a: &Address, n: u32, salt: BytesN<32>) -> BytesN<32> {
    let mut data = Bytes::from_slice(e, b"VEIL_TESTNET_V1");
    data.append(&sale.clone().to_xdr(e));
    data.append(&a.clone().to_xdr(e));
    data.append(&Bytes::from_slice(e, &n.to_be_bytes()));
    data.append(&Bytes::from_slice(e, &salt.to_array()));
    e.crypto().sha256(&data).into()
}
#[contractimpl]
impl Auction {
    // Testnet only. Verify both asset IDs before participating.
    pub fn __constructor(
        e: Env,
        creator: Address,
        xlm: Address,
        asset: Address,
        window: u64,
        first: i128,
    ) {
        creator.require_auth();
        assert!(asset != xlm && (60..=86400).contains(&window));
        assert_eq!(token::TokenClient::new(&e, &asset).decimals(), 7);
        assert_eq!(token::TokenClient::new(&e, &xlm).decimals(), 7);
        let close = e.ledger().timestamp() + window;
        let mut s = Sale {
            creator: creator.clone(),
            xlm,
            asset: asset.clone(),
            close,
            end: close + window,
            expiry: close + window + 86400,
            bids: 0,
            lots: 0,
            state: 0,
            x: 0,
            y: 0,
        };
        assert!(first == 0 || (UNIT..=SUPPLY - DEPOSIT).contains(&first));
        if first > 0 {
            s.state = 1;
            s.x = DEPOSIT + first;
            s.y = SUPPLY - out(DEPOSIT, SUPPLY, first);
        }
        write(&e, &s);
        let here = e.current_contract_address();
        move_asset(
            &e,
            &asset,
            &creator,
            &here,
            if first > 0 { s.y } else { SUPPLY },
        );
        if first > 0 {
            move_asset(&e, &s.xlm, &creator, &here, s.x);
        }
    }
    pub fn info(e: Env) -> Sale {
        read(&e)
    }
    pub fn bid(e: Env, who: Address) -> Option<Bid> {
        e.storage().persistent().get(&who)
    }
    pub fn seal(e: Env, who: Address, hash: BytesN<32>) {
        who.require_auth();
        let mut s = read(&e);
        assert!(
            s.state == 0 && e.ledger().timestamp() < s.close && !e.storage().persistent().has(&who)
        );
        record(
            &e,
            &who,
            &Bid {
                hash,
                lots: 0,
                prefix: 0,
                claimed: false,
            },
        );
        s.bids += 1;
        write(&e, &s);
        move_asset(&e, &s.xlm, &who, &e.current_contract_address(), DEPOSIT);
    }
    pub fn reveal(e: Env, who: Address, n: u32, salt: BytesN<32>) {
        who.require_auth();
        let mut s = read(&e);
        let now = e.ledger().timestamp();
        assert!(s.state == 0 && now >= s.close && now < s.end && (1..=100).contains(&n));
        let mut b = Self::bid(e.clone(), who.clone()).unwrap();
        assert!(b.lots == 0 && b.hash == commitment(&e, &who, n, salt));
        b.prefix = s.lots;
        b.lots = n;
        s.lots += n as i128;
        record(&e, &who, &b);
        write(&e, &s);
    }
    pub fn fund(e: Env, who: Address) {
        who.require_auth();
        let mut s = read(&e);
        let now = e.ledger().timestamp();
        assert!(s.state == 0 && now >= s.end && now < s.expiry && s.lots > 0);
        let raised = s.lots.min(100) * UNIT;
        s.x = DEPOSIT + raised;
        s.y = SUPPLY - raised * 1_000_000;
        s.state = 1;
        write(&e, &s);
        move_asset(&e, &s.xlm, &who, &e.current_contract_address(), DEPOSIT);
    }
    pub fn cancel(e: Env) {
        let mut s = read(&e);
        let now = e.ledger().timestamp();
        assert!(s.state == 0 && now >= s.end && (s.lots == 0 || now >= s.expiry));
        s.state = 2;
        write(&e, &s);
    }
    // A rejected token return must never hold XLM refunds hostage.
    pub fn recover(e: Env) {
        let mut s = read(&e);
        assert!(s.state == 2 && s.y == 0);
        s.creator.require_auth();
        s.y = SUPPLY;
        write(&e, &s);
        move_asset(
            &e,
            &s.asset,
            &e.current_contract_address(),
            &s.creator,
            SUPPLY,
        );
    }
    pub fn claim(e: Env, who: Address) {
        who.require_auth();
        let s = read(&e);
        assert!(s.state != 0);
        let mut b = Self::bid(e.clone(), who.clone()).unwrap();
        assert!(!b.claimed);
        b.claimed = true;
        record(&e, &who, &b);
        let paid = if s.state == 1 {
            cost(b.prefix, b.lots as i128, s.lots)
        } else {
            0
        };
        let here = e.current_contract_address();
        move_asset(&e, &s.xlm, &here, &who, DEPOSIT - paid);
        move_asset(&e, &s.asset, &here, &who, paid * 1_000_000);
    }
    pub fn swap(
        e: Env,
        who: Address,
        buy: bool,
        amount: i128,
        minimum: i128,
        deadline: u64,
    ) -> i128 {
        who.require_auth();
        let mut s = read(&e);
        assert!(s.state == 1 && minimum > 0 && e.ledger().timestamp() <= deadline);
        let (input, output, x, y) = if buy {
            (&s.xlm, &s.asset, s.x, s.y)
        } else {
            (&s.asset, &s.xlm, s.y, s.x)
        };
        let received = out(x, y, amount);
        assert!(received >= minimum && received < y && x + amount <= SUPPLY);
        if buy {
            s.x += amount;
            s.y -= received;
        } else {
            s.y += amount;
            s.x -= received;
        }
        write(&e, &s);
        let here = e.current_contract_address();
        move_asset(&e, input, &who, &here, amount);
        move_asset(&e, output, &here, &who, received);
        received
    }
}
#[cfg(test)]
mod tests;
