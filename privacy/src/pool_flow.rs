use super::*;
extern crate std;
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
const USERS:[&str;5]=[
 "GAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQDZ7H",
 "GABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEJXA",
 "GABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQHGPC",
 "GACAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAJJHP",
 "GACQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKG7N"];
const EXEC:&str="CADAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMSST";
fn setup(e:&Env,buy:bool)->(Address,Vec<Address>,u64){
 e.ledger().set_network_id(NETWORK);
 e.ledger().set_timestamp(1);
 e.cost_estimate().budget().reset_unlimited();
 e.mock_all_auths();
 let create=xdr::HostFunction::CreateContract(xdr::CreateContractArgs{
  contract_id_preimage:xdr::ContractIdPreimage::Asset(xdr::Asset::Native),
  executable:xdr::ContractExecutable::StellarAsset,
 });
 let native:Address=e.host().invoke_function(create).unwrap().try_into_val(e).unwrap();
 assert_eq!(native,Address::from_str(e,XLM));
 let mut users=Vec::new(e);
 for u in USERS {fund(e,u,5_000_000_000);users.push_back(Address::from_str(e,u));}
 let creator=users.pop_back().unwrap();
 let asset=Address::from_str(e,VORB);
 let market=Address::from_str(e,MARKET);
 let label=soroban_sdk::String::from_str(e,"VORB");
 let fixture=std::fs::read("../fixture/target/wasm32v1-none/release/veil_fixture.wasm").unwrap();
 let sale=std::fs::read("../contract/target/wasm32v1-none/release/veil_sale.wasm").unwrap();
 e.register_at(&asset,fixture.as_slice(),(&creator,&label,&label));
 e.register_at(&market,sale.as_slice(),(&creator,&native,&asset,60u64,1_000_000_000i128));
 let deposit=if buy{40_000_000u64}else{4_000_000_000_000u64};
 if !buy{for u in users.iter(){token::Client::new(e,&asset).transfer(&creator,&u,&(deposit as i128));}}
 let id=Address::from_str(e,EXEC);
 let args=(users.clone(),buy,deposit,100u64,200u64);
 if let Ok(path)=std::env::var("VEIL_POOL_WASM"){
  let wasm=std::fs::read(path).unwrap();e.register_at(&id,wasm.as_slice(),args);
 }else{e.register_at(&id,PoolBatch,args);}
 (id,users,deposit)
}
fn proof(e:&Env,p:&mut &[u8])->Proof{Proof{a:take(e,p),b:take(e,p),c:take(e,p)}}
fn number(e:&Env,p:&mut &[u8])->u64{
 let a=take::<32>(e,p).to_array();
 assert!(a[..24].iter().all(|v|*v==0));
 u64::from_be_bytes(a[24..].try_into().unwrap())
}
#[test]
fn incomplete_batch_refunds_once(){
 let e=Env::default();
 let (id,users,_)=setup(&e,true);
 let c=PoolBatchClient::new(&e,&id);
 let xlm=token::Client::new(&e,&Address::from_str(&e,XLM));
 let user=users.first().unwrap();
 let start=xlm.balance(&user);
 c.register(&0,&scalar(&e,1));
 assert!(c.try_refund(&0).is_err());
 e.ledger().set_timestamp(100);
 c.refund(&0);
 assert_eq!(xlm.balance(&user),start);
 assert!(c.try_refund(&0).is_err());
}
#[test]
fn trade_and_redeem(){
 for buy in [true,false]{
  let e=Env::default();
  let (id,users,deposit)=setup(&e,buy);
  let batch=PoolBatchClient::new(&e,&id);
  let packet=std::fs::read(if buy{"target/zk/buy-test.bin"}else{"target/zk/sell-test.bin"}).unwrap();
  let mut p=packet.as_slice();
  let auth=proof(&e,&mut p);
  for i in 0..4{batch.register(&i,&take(&e,&mut p));}
  let mut notes=Vec::new(&e);
  for _ in 0..4{notes.push_back(take(&e,&mut p));}
  let input=number(&e,&mut p);
  let output=number(&e,&mut p);
  p=&p[7*32..];
  e.ledger().set_timestamp(100);
  assert!(batch.try_refund(&0).is_err());
  assert!(batch.try_execute(&auth,&notes,&input,&(output+1)).is_err());
  batch.execute(&auth,&notes,&input,&output);
  assert!(batch.try_execute(&auth,&notes,&input,&output).is_err());
  let (a,b)=assets(&e,buy);
  let pay=token::Client::new(&e,&a);
  let receive=token::Client::new(&e,&b);
  for i in 0..4{
   let claim=proof(&e,&mut p);
   p=&p[64..];
   let amount=number(&e,&mut p);
   let refund=number(&e,&mut p);
   let user=users.get(i).unwrap();
   let before=(pay.balance(&user),receive.balance(&user));
   assert!(refund<deposit);
   batch.redeem(&i,&amount,&refund,&claim);
   assert_eq!(pay.balance(&user),before.0+refund as i128);
   assert_eq!(receive.balance(&user),before.1+amount as i128);
   assert!(batch.try_redeem(&i,&amount,&refund,&claim).is_err());
  }
  assert!(p.is_empty());
  assert_eq!((batch.info().input_left,batch.info().output_left),(0,0));
  assert_eq!((pay.balance(&id),receive.balance(&id)),(0,0));
 }
}
