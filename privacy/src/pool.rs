use super::{verify_inputs, Proof, VerificationKey};
use soroban_sdk::{contract,contractimpl,contractclient,contracttype,token,vec,Address,Bytes,BytesN,Env,IntoVal,Symbol,Vec,U256};
use soroban_sdk::auth::{ContractContext,InvokerContractAuthEntry,SubContractInvocation};

const NETWORK:[u8;32]=[206,224,48,45,89,132,77,50,189,202,145,92,130,3,221,68,179,63,187,126,220,25,5,30,163,122,190,223,40,236,212,114];
const MARKET:&str="CAURCPPZJHCCKKGLPLQEH35TNLNN3C5QIDWIC4DBJNOWMDVPIPXJN5R5";
const VORB:&str="CAP73PP3EZBHONZMFKOY7I3IUUF5XXU6IQUIJ4GS7QREDQJ5V4XV4QFD";
const XLM:&str="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const CAP:u64=10_000_000_000_000_000;

#[contracttype]
pub struct Sale {
 pub creator:Address,pub xlm:Address,pub asset:Address,pub close:u64,pub end:u64,pub expiry:u64,
 pub bids:u32,pub lots:i128,pub state:u32,pub x:i128,pub y:i128
}
#[contractclient(name="MarketClient")]
pub trait MarketInterface {
 fn info(e:Env)->Sale;
 fn swap(e:Env,who:Address,buy:bool,amount:i128,minimum:i128,deadline:u64)->i128;
}
#[contracttype]
#[derive(Clone)]
pub struct Batch {
 pub traders:Vec<Address>,pub orders:Vec<Option<BytesN<32>>>,pub notes:Vec<BytesN<32>>,
 pub paid:Vec<bool>,pub buy:bool,pub deposit:u64,pub close:u64,pub deadline:u64,
 pub input_left:u64,pub output_left:u64
}
fn read(e:&Env)->Batch {e.storage().instance().get(&0u32).unwrap()}
fn save(e:&Env,b:&Batch){
 let i=e.storage().instance();
 i.set(&0u32,b);
 i.extend_ttl(100_000,200_000);
}
fn assets(e:&Env,buy:bool)->(Address,Address){
 let a=Address::from_str(e,XLM);
 let b=Address::from_str(e,VORB);
 if buy{(a,b)}else{(b,a)}
}
fn scalar(e:&Env,n:u64)->BytesN<32>{
 BytesN::try_from(U256::from_u128(e,n as u128).to_be_bytes()).unwrap()
}
fn push_address(e:&Env,buf:&mut Bytes,id:&Address){
 let mut a=[0u8;56];
 id.to_string().copy_into_slice(&mut a);
 buf.append(&Bytes::from_slice(e,&a));
 buf.push_back(b'|');
}
// Single-use contract, round number 1. Match web/pool-batch.mjs.
fn scope(e:&Env,b:&Batch,i:u32)->BytesN<32>{
 let mut buf=Bytes::from_slice(e,b"VEIL_POOL_V1|TESTNET|");
 push_address(e,&mut buf,&e.current_contract_address());
 push_address(e,&mut buf,&Address::from_str(e,MARKET));
 push_address(e,&mut buf,&Address::from_str(e,VORB));
 buf.append(&Bytes::from_slice(e,b"1|"));
 let mut digits=[0u8;20];
 let mut n=b.deadline;
 let mut pos=20;
 while n>0{pos-=1;digits[pos]=b'0'+(n%10) as u8;n/=10;}
 buf.append(&Bytes::from_slice(e,&digits[pos..]));
 buf.append(&Bytes::from_slice(e,if b.buy{b"|BUY|"}else{b"|SELL|"}));
 for t in b.traders.iter(){push_address(e,&mut buf,&t);}
 buf.push_back(b'0'+i as u8);
 let mut out=[0u8;32];
 out[1..].copy_from_slice(&e.crypto().sha256(&buf).to_array()[..31]);
 BytesN::from_array(e,&out)
}
fn take<const N:usize>(e:&Env,data:&mut &[u8])->BytesN<N>{
 let (a,rest)=data.split_at(N);*data=rest;
 BytesN::from_array(e,a.try_into().unwrap())
}
fn key(e:&Env,mut data:&[u8])->VerificationKey{
 let mut vk=VerificationKey{alpha:take(e,&mut data),beta:take(e,&mut data),gamma:take(e,&mut data),delta:take(e,&mut data),ic:Vec::new(e)};
 while !data.is_empty(){vk.ic.push_back(take(e,&mut data));}
 vk
}
#[contract]
pub struct PoolBatch;
#[contractimpl]
impl PoolBatch{
 pub fn __constructor(e:Env,traders:Vec<Address>,buy:bool,deposit:u64,close:u64,deadline:u64){
  assert_eq!(e.ledger().network_id().to_array(),NETWORK);
  let now=e.ledger().timestamp();
  assert!(now<close&&close<deadline&&deadline-now<=86400);
  assert!(deposit>0&&deposit<=CAP/4&&traders.len()==4);
  for i in 0..4{
   assert!(traders.get(i).unwrap()!=e.current_contract_address());
   for j in 0..i{assert!(traders.get(i)!=traders.get(j));}
  }
  save(&e,&Batch{traders,buy,deposit,close,deadline,orders:vec![&e,None,None,None,None],
   notes:Vec::new(&e),paid:vec![&e,false,false,false,false],input_left:0,output_left:0});
 }
 pub fn info(e:Env)->Batch{read(&e)}
 pub fn register(e:Env,slot:u32,order:BytesN<32>){
  let mut b=read(&e);
  assert!(slot<4&&e.ledger().timestamp()<b.close&&b.orders.get(slot).unwrap().is_none());
  assert!(order!=scalar(&e,0));
  let who=b.traders.get(slot).unwrap();
  who.require_auth();
  b.orders.set(slot,Some(order));
  b.input_left+=b.deposit;
  save(&e,&b);
  token::Client::new(&e,&assets(&e,b.buy).0).transfer(&who,&e.current_contract_address(),&(b.deposit as i128));
 }
 pub fn refund(e:Env,slot:u32){
  let mut b=read(&e);
  let now=e.ledger().timestamp();
  assert!(slot<4&&b.notes.is_empty()&&now>=b.close&&(now>b.deadline||b.orders.iter().any(|o|o.is_none())));
  assert!(b.orders.get(slot).unwrap().is_some()&&!b.paid.get(slot).unwrap());
  b.paid.set(slot,true);b.input_left-=b.deposit;save(&e,&b);
  token::Client::new(&e,&assets(&e,b.buy).0).transfer(&e.current_contract_address(),&b.traders.get(slot).unwrap(),&(b.deposit as i128));
 }
 pub fn execute(e:Env,proof:Proof,notes:Vec<BytesN<32>>,input:u64,output:u64){
  let mut b=read(&e);
  let now=e.ledger().timestamp();
  assert!(now>=b.close&&now<=b.deadline&&b.notes.is_empty()&&notes.len()==4);
  assert!(input>=4&&input<=b.input_left&&output>=4&&output<=CAP&&b.input_left==4*b.deposit);
  let market=Address::from_str(&e,MARKET);
  let client=MarketClient::new(&e,&market);
  let state=client.info();
  assert!(state.state==1&&state.xlm==Address::from_str(&e,XLM)&&state.asset==Address::from_str(&e,VORB));
  let (x,y)=if b.buy{(state.x,state.y)}else{(state.y,state.x)};
  assert!(x>0&&y>0&&x+input as i128<=CAP as i128&&y<=CAP as i128);
  let mut signals=Vec::new(&e);
  for order in b.orders.iter(){signals.push_back(order.unwrap());}
  signals.append(&notes);
  signals.push_back(scalar(&e,input));signals.push_back(scalar(&e,output));
  for i in 0..4{signals.push_back(scope(&e,&b,i));}
  for n in [b.deposit,x as u64,y as u64]{signals.push_back(scalar(&e,n));}
  assert!(verify_inputs(e.clone(),key(&e,include_bytes!("../fixtures/pool.vk")),proof,signals));
  let here=e.current_contract_address();
  let (a,z)=assets(&e,b.buy);
  let pay=token::Client::new(&e,&a);
  let receive=token::Client::new(&e,&z);
  let before=(pay.balance(&here),receive.balance(&here));
  b.notes=notes;b.input_left-=input;b.output_left=output;save(&e,&b);
  let n=input as i128;
  e.authorize_as_current_contract(vec![&e,InvokerContractAuthEntry::Contract(SubContractInvocation{
    context:ContractContext{contract:a.clone(),fn_name:Symbol::new(&e,"transfer"),args:(here.clone(),market.clone(),n).into_val(&e)},
    sub_invocations:Vec::new(&e)
  })]);
  assert_eq!(client.swap(&here,&b.buy,&n,&(output as i128),&b.deadline),output as i128);
  assert_eq!(pay.balance(&here),before.0-n);
  assert_eq!(receive.balance(&here),before.1+output as i128);
 }
 pub fn redeem(e:Env,slot:u32,amount:u64,refund:u64,proof:Proof){
  let mut b=read(&e);
  assert!(slot<4&&b.notes.len()==4&&!b.paid.get(slot).unwrap());
  assert!(amount>0&&amount<=b.output_left&&refund<b.deposit&&refund<=b.input_left);
  let who=b.traders.get(slot).unwrap();who.require_auth();
  let signals=vec![&e,b.notes.get(slot).unwrap(),scope(&e,&b,slot),scalar(&e,amount),scalar(&e,refund)];
  assert!(verify_inputs(e.clone(),key(&e,include_bytes!("../fixtures/redeem.vk")),proof,signals));
  b.paid.set(slot,true);b.input_left-=refund;b.output_left-=amount;save(&e,&b);
  let (a,z)=assets(&e,b.buy);
  let here=e.current_contract_address();
  if refund>0{token::Client::new(&e,&a).transfer(&here,&who,&(refund as i128));}
  token::Client::new(&e,&z).transfer(&here,&who,&(amount as i128));
 }
}

#[cfg(test)]
mod tests {
 use super::*;
 extern crate std;
 use soroban_sdk::testutils::{Address as _, Ledger};
 #[test]
 fn check_proof_packets(){
  for (name,count) in [("pool",17usize),("redeem",4usize)]{
   let e=Env::default();
   e.cost_estimate().budget().reset_unlimited();
   let raw=std::fs::read(std::format!("target/zk/{}.bin",name)).unwrap();
   let len=512+64*count;
   let pinned:&[u8]=if count==17{include_bytes!("../fixtures/pool.vk")}else{include_bytes!("../fixtures/redeem.vk")};
   assert_eq!(&raw[..len],pinned);
   let mut rest=&raw[len..];
   let proof=Proof{a:take(&e,&mut rest),b:take(&e,&mut rest),c:take(&e,&mut rest)};
   let mut inputs=Vec::new(&e);
   for _ in 0..count {inputs.push_back(take(&e,&mut rest));}
   assert!(rest.is_empty());
   assert!(verify_inputs(e.clone(),key(&e,pinned),Proof{a:proof.a.clone(),b:proof.b.clone(),c:proof.c.clone()},inputs.clone()));
   inputs.set(0,scalar(&e,0));
   assert!(!verify_inputs(e.clone(),key(&e,pinned),proof,inputs));
  }
 }
 #[test]
 fn deadline_and_slot_guards(){
  let e=Env::default();
  e.ledger().set_network_id(NETWORK);
  let traders=vec![&e,Address::generate(&e),Address::generate(&e),Address::generate(&e),Address::generate(&e)];
  let args=(traders.clone(),true,100u64,100u64,200u64);
  let id=if let Ok(path)=std::env::var("VEIL_POOL_WASM"){
   let wasm=std::fs::read(path).unwrap();e.register(wasm.as_slice(),args)
  }else{e.register(PoolBatch,args)};
  let c=PoolBatchClient::new(&e,&id);
  assert_eq!(c.info().traders,traders);
  assert!(c.try_register(&4,&scalar(&e,1)).is_err());
  assert!(c.try_register(&0,&scalar(&e,0)).is_err());
  assert!(c.try_refund(&0).is_err());
  e.ledger().set_timestamp(100);
  assert!(c.try_register(&0,&scalar(&e,1)).is_err());
  assert!(c.try_refund(&0).is_err());
  assert_eq!(c.info().input_left,0);
 }
}

#[cfg(all(test, feature="flow"))]
#[path="pool_flow.rs"]
mod flow;
