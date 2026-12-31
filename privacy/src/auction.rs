use super::{check, Proof, VerificationKey};
use soroban_sdk::{contract, contractimpl, contracttype, vec, Address, Bytes, BytesN, Env, Vec, U256};
use soroban_sdk::crypto::bn254::Fr;

// Only the public verification key is part of this development build.
const KEY: &[u8;960] = include_bytes!("../fixtures/batch.vk");
const TESTNET: [u8;32] = [
 206,224,48,45,89,132,77,50,189,202,145,92,130,3,221,68,
 179,63,187,126,220,25,5,30,163,122,190,223,40,236,212,114
];

fn take<const N: usize>(e: &Env, data: &mut &[u8]) -> BytesN<N> {
    let (v, rest) = data.split_at(N);
    *data = rest;
    BytesN::from_array(e, v.try_into().unwrap())
}

fn key(e: &Env) -> VerificationKey {
    let mut raw = KEY.as_slice();
    let mut vk = VerificationKey {
        alpha: take(e,&mut raw), beta: take(e,&mut raw),
        gamma: take(e,&mut raw), delta: take(e,&mut raw), ic: Vec::new(e),
    };
    for _ in 0..8 { vk.ic.push_back(take(e,&mut raw)); }
    vk
}

#[contracttype]
#[derive(Clone)]
pub struct Round {
    pub bidders: Vec<Address>,
    pub bids: Vec<Option<BytesN<32>>>,
    pub close: u64,
    pub expiry: u64,
    pub notes: Vec<BytesN<32>>,
    pub raised: u64,
    pub cancelled: bool,
}

fn store(e:&Env, r:&Round) {
    let s=e.storage().instance();
    s.set(&0u32,r);
    s.extend_ttl(100_000,200_000);
}

fn scope(e:&Env, slot:u32, who:&Address) -> BytesN<32> {
    let mut data=Bytes::from_slice(e,b"VEIL_BATCH_V1|TESTNET|");
    let mut buf=[0u8;56];
    e.current_contract_address().to_string().copy_into_slice(&mut buf);
    data.append(&Bytes::from_slice(e,&buf));
    data.append(&Bytes::from_slice(e,&[b'|',b'0'+slot as u8,b'|']));
    who.to_string().copy_into_slice(&mut buf);
    data.append(&Bytes::from_slice(e,&buf));
    let digest=e.crypto().sha256(&data).to_array();
    let mut out=[0u8;32];
    out[1..].copy_from_slice(&digest[..31]);
    BytesN::from_array(e,&out)
}

#[contract]
pub struct Auction;

#[cfg(feature="escrow")]
mod escrow;
#[cfg(feature="claims")]
mod claims;

#[cfg(not(feature="escrow"))]
#[contractimpl]
impl Auction {
    pub fn __constructor(e:Env, first:Address, second:Address, close:u64, expiry:u64) {
        initialize(e,first,second,close,expiry)
    }
}

fn initialize(e:Env, first:Address, second:Address, close:u64, expiry:u64) {
        assert_eq!(e.ledger().network_id().to_array(),TESTNET);
        let now=e.ledger().timestamp();
        assert!(first!=second && now<close && close<expiry && expiry-now<=86400);
        store(&e,&Round{
            bidders:vec![&e,first,second],bids:vec![&e,None,None],close,expiry,
            notes:Vec::new(&e),raised:0,cancelled:false,
        });
}

#[contractimpl]
impl Auction {
    pub fn info(e:Env)->Round {
        e.storage().instance().get(&0u32).unwrap()
    }

    pub fn register_bid(e:Env,slot:u32,bid:BytesN<32>){
        let mut r=Self::info(e.clone());
        assert!(slot<2 && e.ledger().timestamp()<r.close && !r.cancelled && r.notes.is_empty());
        let who=r.bidders.get(slot).unwrap();
        who.require_auth();
        assert!(r.bids.get(slot).unwrap().is_none());
        assert!(bid!=BytesN::from_array(&e,&[0;32]) && Fr::from_bytes(bid.clone()).to_bytes()==bid);
        #[cfg(feature="claims")]
        assert!(Self::vault(e.clone()).funded);
        #[cfg(feature="escrow")]
        escrow::lock(&e,&who);
        r.bids.set(slot,Some(bid));
        store(&e,&r);
    }

    pub fn settle(e:Env,proof:Proof,first:BytesN<32>,second:BytesN<32>,raised:u64){
        let mut r=Self::info(e.clone());
        let now=e.ledger().timestamp();
        assert!(!r.cancelled && r.notes.is_empty() && now>=r.close && now<r.expiry);
        assert!((20_000_000..=1_000_000_000).contains(&raised) && raised%10_000_000==0);
        let total=BytesN::try_from(U256::from_u128(&e,raised as u128).to_be_bytes()).unwrap();
        let signals=vec![&e,
            r.bids.get(0).unwrap().unwrap(),r.bids.get(1).unwrap().unwrap(),
            first.clone(),second.clone(),total,
            scope(&e,0,&r.bidders.get(0).unwrap()),scope(&e,1,&r.bidders.get(1).unwrap())
        ];
        assert!(check(e.clone(),key(&e),proof,signals));
        r.notes=vec![&e,first,second];
        r.raised=raised;
        store(&e,&r);
    }

    pub fn cancel(e:Env){
        let mut r=Self::info(e.clone());
        let now=e.ledger().timestamp();
        assert!(!r.cancelled && r.notes.is_empty() && now>=r.close);
        assert!(now>=r.expiry || r.bids.iter().any(|bid|bid.is_none()));
        r.cancelled=true;
        store(&e,&r);
    }
}

#[cfg(all(test,not(feature="escrow")))]
mod tests {
    extern crate std;
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};
    const SALE:&str="CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5";
    const FIRST:&str="GCAMKSFJ6ZKGWEC5C6SSKDWND56URY3F7YZOTZULQB6EMU3EAYDFYCUO";
    const SECOND:&str="GAANAA67KPRYZQUCV3W6T7NYBQ6BVMEWHNXHTJCZ7JK7TTFRLUUQC74L";
    struct Packet {
        proof:Proof,
        bids:[BytesN<32>;2],
        notes:[BytesN<32>;2],
    }
    fn packet(e:&Env)->Packet {
        let data=include_bytes!("../fixtures/vorb-batch.bin");
        assert_eq!(&data[..960],KEY);
        let mut bytes=&data[960..];
        Packet {
            proof:Proof{a:take(e,&mut bytes),b:take(e,&mut bytes),c:take(e,&mut bytes)},
            bids:[take(e,&mut bytes),take(e,&mut bytes)],
            notes:[take(e,&mut bytes),take(e,&mut bytes)],
        }
    }
    fn setup(e:&Env,other_sale:bool,other_account:bool)->Address {
        e.ledger().set_network_id(TESTNET);
        e.ledger().set_timestamp(1);
        let id=if other_sale {Address::generate(e)} else {Address::from_str(e,SALE)};
        let second=if other_account {Address::generate(e)} else {Address::from_str(e,SECOND)};
        let args=(Address::from_str(e,FIRST),second,100u64,200u64);
        if let Some(path)=std::env::var_os("VEIL_AUCTION_WASM") {
            let wasm=std::fs::read(path).unwrap();
            e.register_at(&id,wasm.as_slice(),args)
        } else { e.register_at(&id,Auction,args) }
    }
    #[test]
    fn signed_slots_and_one_settlement(){
        let e=Env::default();
        let id=setup(&e,false,false);
        let c=AuctionClient::new(&e,&id);
        let p=packet(&e);
        assert!(c.try_register_bid(&0,&p.bids[0]).is_err());
        e.mock_all_auths();
        c.register_bid(&1,&p.bids[1]);
        assert_eq!(e.auths()[0].0,Address::from_str(&e,SECOND));
        c.register_bid(&0,&p.bids[0]);
        assert_eq!(e.auths()[0].0,Address::from_str(&e,FIRST));
        assert!(c.try_register_bid(&0,&p.bids[1]).is_err());
        let attempt=|| c.try_settle(&p.proof,&p.notes[0],&p.notes[1],&1_000_000_000);
        assert!(attempt().is_err());
        e.ledger().set_timestamp(100);
        assert!(c.try_cancel().is_err());
        assert!(c.try_settle(&p.proof,&p.notes[1],&p.notes[0],&1_000_000_000).is_err());
        assert!(c.try_settle(&p.proof,&p.notes[0],&p.notes[1],&990_000_000).is_err());
        assert!(c.info().notes.is_empty());
        c.settle(&p.proof,&p.notes[0],&p.notes[1],&1_000_000_000);
        assert_eq!(c.info().notes.get(0).unwrap(),p.notes[0]);
        assert_eq!(c.info().raised,1_000_000_000);
        assert!(attempt().is_err());
        e.ledger().set_timestamp(200);
        assert!(c.try_cancel().is_err());
    }
    #[test]
    fn binding_and_timeout(){
        for (other_sale,other_account,swap) in [(true,false,false),(false,true,false),(false,false,true)] {
            let e=Env::default();
            let id=setup(&e,other_sale,other_account);
            e.mock_all_auths();
            let c=AuctionClient::new(&e,&id);
            let p=packet(&e);
            c.register_bid(&0,&p.bids[swap as usize]);
            c.register_bid(&1,&p.bids[(!swap) as usize]);
            e.ledger().set_timestamp(199);
            assert!(c.try_settle(&p.proof,&p.notes[0],&p.notes[1],&1_000_000_000).is_err());
            assert!(c.info().notes.is_empty());
            e.ledger().set_timestamp(200);
            c.cancel();
            assert!(c.info().cancelled);
            assert!(c.try_cancel().is_err());
        }
    }
    #[test]
    fn valid_proof_expires_at_deadline(){
        let e=Env::default();
        let id=setup(&e,false,false);
        e.mock_all_auths();
        let c=AuctionClient::new(&e,&id);
        let p=packet(&e);
        c.register_bid(&0,&p.bids[0]);
        c.register_bid(&1,&p.bids[1]);
        e.ledger().set_timestamp(200);
        assert!(c.try_settle(&p.proof,&p.notes[0],&p.notes[1],&1_000_000_000).is_err());
        assert_eq!(c.info().raised,0);
        assert!(c.info().notes.is_empty());
        c.cancel();
        assert!(c.info().cancelled);
    }
    #[test]
    fn incomplete_round(){
        let e=Env::default();
        let id=setup(&e,false,false);
        e.mock_all_auths();
        let c=AuctionClient::new(&e,&id);
        let p=packet(&e);
        assert!(c.try_register_bid(&2,&p.bids[0]).is_err());
        assert!(c.try_register_bid(&0,&BytesN::from_array(&e,&[0;32])).is_err());
        assert!(c.try_register_bid(&0,&BytesN::from_array(&e,&[255;32])).is_err());
        c.register_bid(&0,&p.bids[0]);
        assert!(c.try_cancel().is_err());
        e.ledger().set_timestamp(100);
        assert!(c.try_register_bid(&1,&p.bids[1]).is_err());
        assert!(c.try_settle(&p.proof,&p.notes[0],&p.notes[1],&1_000_000_000).is_err());
        c.cancel();
        assert!(c.info().cancelled);
    }
}
