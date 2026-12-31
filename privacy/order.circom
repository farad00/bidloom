pragma circom 2.2.0;
include "circomlib/circuits/poseidon.circom";
template Order(){
 signal input scope;
 signal input deposit;
 signal input size;
 signal input minimum;
 signal input nonce;
 signal output order;
 component seal = Poseidon(6);
 seal.inputs[0] <== 3;
 seal.inputs[1] <== scope;
 seal.inputs[2] <== deposit;
 seal.inputs[3] <== size;
 seal.inputs[4] <== minimum;
 seal.inputs[5] <== nonce;
 order <== seal.out;
}
component main = Order();
