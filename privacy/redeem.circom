pragma circom 2.2.0;
include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";
template Redeem(){
 signal input scope;
 signal input amount;
 signal input refund;
 signal input nonce;
 signal output note;
 component r=Num2Bits(248);
 r.in <== nonce;
 component a=Num2Bits(54);
 a.in <== amount-1;
 component b=Num2Bits(54);
 b.in <== refund;
 component hash=Poseidon(5);
 hash.inputs[0] <== 4;
 hash.inputs[1] <== scope;
 hash.inputs[2] <== amount;
 hash.inputs[3] <== refund;
 hash.inputs[4] <== nonce;
 note <== hash.out;
}
component main {public [scope,amount,refund]}=Redeem();
