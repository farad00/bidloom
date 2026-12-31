use super::*;
use soroban_sdk::token;
const CAP: i128 = 1_000_000_000_000_000;
const CLAIM_KEY: &[u8;768] = include_bytes!("../../fixtures/withdraw.vk");

#[contracttype]
#[derive(Clone)]
pub struct Vault {
    pub token: Address,
    pub sponsor: Address,
    pub funded: bool,
    pub withdrawn: Vec<u64>,
    pub reclaimed: bool,
}

fn save(e: &Env, v: &Vault) {
    let s=e.storage().instance();
    s.set(&2u32,v);
    s.extend_ttl(100_000,200_000);
}

fn claim_key(e:&Env) -> VerificationKey {
    let mut raw=CLAIM_KEY.as_slice();
    let mut vk=VerificationKey {
        alpha:take(e,&mut raw),beta:take(e,&mut raw),
        gamma:take(e,&mut raw),delta:take(e,&mut raw),ic:Vec::new(e)
    };
    for _ in 0..5 {vk.ic.push_back(take(e,&mut raw));}
    vk
}

fn scalar(e:&Env,n:u64)->BytesN<32>{
    BytesN::try_from(U256::from_u128(e,n as u128).to_be_bytes()).unwrap()
}

#[contractimpl]
impl Auction {
    pub fn __constructor(e:Env,first:Address,second:Address,close:u64,expiry:u64,asset:Address,token:Address,sponsor:Address){
        let id=e.current_contract_address();
        assert!(first!=id && second!=id && sponsor!=id && token!=id && token!=asset);
        assert!(asset==Address::from_str(&e,escrow::XLM));
        initialize(e.clone(),first,second,close,expiry);
        escrow::save(&e,&escrow::Escrow{asset,amount:escrow::BOND,returned:vec![&e,false,false]});
        save(&e,&Vault{token,sponsor,funded:false,withdrawn:vec![&e,0,0],reclaimed:false});
    }

    pub fn vault(e:Env)->Vault {
        e.storage().instance().get(&2u32).unwrap()
    }

    pub fn fund(e:Env){
        let mut v=Self::vault(e.clone());
        assert!(!v.funded && e.ledger().timestamp()<Self::info(e.clone()).close);
        v.sponsor.require_auth();
        let t=token::Client::new(&e,&v.token);
        let id=e.current_contract_address();
        assert_eq!(t.decimals(),7);
        let before=t.balance(&id);
        t.transfer(&v.sponsor,&id,&CAP);
        assert_eq!(t.balance(&id),before+CAP);
        v.funded=true;
        save(&e,&v);
    }

    // Only the unused reserve can return to the sponsor.
    pub fn reclaim(e:Env){
        let mut v=Self::vault(e.clone());
        let r=Self::info(e.clone());
        assert!(v.funded && !v.reclaimed && (r.cancelled || r.notes.len()==2));
        let unused=CAP-r.raised as i128*1_000_000;
        v.reclaimed=true;
        save(&e,&v);
        if unused>0 {
            token::Client::new(&e,&v.token).transfer(&e.current_contract_address(),&v.sponsor,&unused);
        }
    }

    pub fn withdraw(e:Env,slot:u32,amount:u64,proof:Proof){
        let r=Self::info(e.clone());
        let mut v=Self::vault(e.clone());
        assert!(slot<2 && amount>0 && v.funded && !r.cancelled && r.notes.len()==2);
        let owner=r.bidders.get(slot).unwrap();
        owner.require_auth();
        let prior=v.withdrawn.get(slot).unwrap();
        let next=prior.checked_add(amount).unwrap();
        assert!(next as i128+v.withdrawn.get(1-slot).unwrap() as i128<=r.raised as i128*1_000_000);
        let inputs=vec![&e,r.notes.get(slot).unwrap(),scope(&e,slot,&owner),scalar(&e,prior),scalar(&e,amount)];
        assert!(crate::verify_inputs(e.clone(),claim_key(&e),proof,inputs));
        v.withdrawn.set(slot,next);
        save(&e,&v);
        let t=token::Client::new(&e,&v.token);
        let before=t.balance(&owner);
        t.transfer(&e.current_contract_address(),&owner,&(amount as i128));
        assert_eq!(t.balance(&owner),before+amount as i128);
    }
}
#[cfg(test)]
mod tests {
    extern crate std;
    use super::*;
    use super::super::escrow::{XLM,BOND};
    use soroban_sdk::testutils::Address as _;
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

    fn setup(e: &Env) -> (Address, Address, Address, Address, Address) {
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

        let sponsor=Address::generate(e);
        let token=e.register(
            include_bytes!("../../../fixture/target/wasm32v1-none/release/veil_fixture.wasm").as_slice(),
            (&sponsor,soroban_sdk::String::from_str(e,"Local reserve"),soroban_sdk::String::from_str(e,"VTEST"))
        );
        let args=(&a,&b,100u64,200u64,&asset,&token,&sponsor);
        if let Some(path)=std::env::var_os("VEIL_CLAIMS_WASM"){
            let bytes=std::fs::read(path).unwrap();
            e.register_at(&id,bytes.as_slice(),args);
        }else{
            e.register_at(&id,Auction,args);
        }
        fund(e,FIRST,BOND);
        fund(e,SECOND,BOND);
        (id,token,sponsor,a,b)
    }
    fn proof(e:&Env,bytes:&[u8])->Proof {
        let mut raw=bytes;
        Proof{a:take(e,&mut raw),b:take(e,&mut raw),c:take(e,&mut raw)}
    }
    #[test]
    fn partial_claims_and_replay(){
        let e=Env::default();
        let (id,asset,sponsor,a,b)=setup(&e);
        let c=AuctionClient::new(&e,&id);
        let t=token::Client::new(&e,&asset);
        let data=include_bytes!("../../fixtures/claims.bin");
        assert_eq!(&data[..960],KEY);
        let batch=proof(&e,&data[960..]);
        let mut fields=&data[1216..];
        let w:[BytesN<32>;4]=core::array::from_fn(|_|take(&e,&mut fields));
        let withdrawal=|i:usize|{
            let off=1440+i*1152;
            assert_eq!(&data[off..off+768],CLAIM_KEY);
            proof(&e,&data[off+768..])
        };
        let initial=t.balance(&sponsor);
        assert!(c.try_fund().is_err());
        e.mock_all_auths();
        assert!(c.try_register_bid(&0,&w[0]).is_err());
        c.fund();
        assert_eq!(t.balance(&id),CAP);
        assert!(c.try_fund().is_err());
        assert!(c.try_reclaim().is_err());
        c.register_bid(&0,&w[0]);
        c.register_bid(&1,&w[1]);
        let part=100_000_000_000_000u64;
        let first=withdrawal(0);
        let second=withdrawal(1);
        let third=withdrawal(2);
        assert!(c.try_withdraw(&0,&part,&first).is_err());
        e.ledger().set_timestamp(100);
        c.settle(&batch,&w[2],&w[3],&800_000_000);
        c.reclaim();
        assert!(c.try_reclaim().is_err());
        assert_eq!(t.balance(&sponsor),initial-8*part as i128);
        e.mock_auths(&[]);
        assert!(c.try_withdraw(&0,&part,&first).is_err());
        e.mock_all_auths();
        assert!(c.try_withdraw(&0,&0,&first).is_err());
        assert!(c.try_withdraw(&1,&part,&first).is_err());
        assert!(c.try_withdraw(&0,&(part+1),&first).is_err());
        assert!(c.try_withdraw(&0,&(2*part),&second).is_err());
        assert_eq!(t.balance(&a),0);
        c.withdraw(&0,&part,&first);
        assert_eq!(e.auths()[0].0,a);
        assert_eq!(t.balance(&a),part as i128);
        assert!(c.try_withdraw(&0,&part,&first).is_err());
        assert_eq!(c.vault().withdrawn.get(0),Some(part));
        c.refund(&0);
        c.refund(&1);
        e.ledger().set_timestamp(201);
        c.withdraw(&1,&(5*part),&third);
        c.withdraw(&0,&(2*part),&second);
        assert_eq!(t.balance(&a),3*part as i128);
        assert_eq!(t.balance(&b),5*part as i128);
        assert_eq!(t.balance(&id),0);
        assert!(c.try_withdraw(&0,&part,&first).is_err());
        assert_eq!(t.balance(&a)+t.balance(&b)+t.balance(&sponsor),initial);
        // Exercise the token contract after redemption, separately from the vault.
        t.transfer(&a,&b,&10_000_000i128);
        assert_eq!(e.auths()[0].0,a);
        assert_eq!(t.balance(&a),3*part as i128-10_000_000);
        assert_eq!(t.balance(&b),5*part as i128+10_000_000);
        assert_eq!(t.balance(&id),0);
    }

    #[test]
    fn cancellation_restores_unsold_inventory(){
        let e=Env::default();
        let (id,asset,sponsor,_,_)=setup(&e);
        let c=AuctionClient::new(&e,&id);
        let t=token::Client::new(&e,&asset);
        let initial=t.balance(&sponsor);
        e.mock_all_auths();
        c.fund();
        e.ledger().set_timestamp(100);
        c.cancel();
        e.mock_auths(&[]);
        c.reclaim();
        assert_eq!(t.balance(&sponsor),initial);
        assert_eq!(t.balance(&id),0);
        assert!(c.try_reclaim().is_err());
    }
}
