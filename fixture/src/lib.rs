#![no_std]
// Test fixture only. Implements the token methods called by Auction.
use soroban_sdk::{contract, contractimpl, Address, Env, String};
#[contract]
pub struct Fixture;
fn set(e: &Env, a: &Address, n: i128) {
    let p = e.storage().persistent();
    p.set(a, &n);
    p.extend_ttl(a, 100_000, 200_000);
}
#[contractimpl]
impl Fixture {
    pub fn __constructor(e: Env, owner: Address, name: String, ticker: String) {
        e.storage().instance().set(&0u32, &name);
        e.storage().instance().set(&1u32, &ticker);
        set(&e, &owner, 10_000_000_000_000_000);
        e.storage().instance().extend_ttl(100_000, 200_000);
    }
    pub fn decimals(_e: Env) -> u32 {
        7
    }
    pub fn name(e: Env) -> String {
        e.storage().instance().get(&0u32).unwrap()
    }
    pub fn symbol(e: Env) -> String {
        e.storage().instance().get(&1u32).unwrap()
    }
    pub fn balance(e: Env, id: Address) -> i128 {
        e.storage().persistent().get(&id).unwrap_or(0)
    }
    pub fn transfer(e: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        let n = Self::balance(e.clone(), from.clone());
        assert!(amount >= 0 && n >= amount);
        if from != to {
            let m = Self::balance(e.clone(), to.clone());
            set(&e, &from, n - amount);
            set(&e, &to, m + amount);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn transfers_conserve_supply() {
        let e = Env::default();
        e.mock_all_auths();
        let owner = Address::generate(&e);
        let buyer = Address::generate(&e);
        let name = String::from_str(&e, "Orbit");
        let ticker = String::from_str(&e, "ORB");
        let id = e.register(Fixture, (&owner, &name, &ticker));
        let token = FixtureClient::new(&e, &id);
        assert_eq!(token.name(), name);
        assert_eq!(token.symbol(), ticker);
        assert_eq!(token.decimals(), 7);
        let supply = 10_000_000_000_000_000i128;
        assert_eq!(token.balance(&owner), supply);
        token.transfer(&owner, &buyer, &12);
        token.transfer(&buyer, &buyer, &10);
        assert!(token.try_transfer(&buyer, &owner, &13).is_err());
        assert!(token.try_transfer(&owner, &buyer, &-1).is_err());
        assert_eq!(token.balance(&buyer), 12);
        assert_eq!(token.balance(&owner), supply - 12);
    }
}
