pragma circom 2.2.0;
include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";

// Public note is fixed by settlement. Prior is read from contract storage.
// All token quantities use 7-decimal base units.
template Withdrawal() {
    signal input scope;
    signal input prior;
    signal input amount;
    signal input paid;
    signal input nonce;
    signal output note;

    component secret = Num2Bits(248);
    secret.in <== nonce;
    component price = Num2Bits(30);
    price.in <== paid;
    component cap = Num2Bits(30);
    cap.in <== 1000000000-paid;
    component previous = Num2Bits(50);
    previous.in <== prior;
    component positive = Num2Bits(50);
    positive.in <== amount-1;
    component remaining = Num2Bits(50);
    remaining.in <== paid*1000000-prior-amount;

    component commitment = Poseidon(5);
    commitment.inputs[0] <== 2;
    commitment.inputs[1] <== scope;
    commitment.inputs[2] <== paid*1000000;
    commitment.inputs[3] <== 1000000000-paid;
    commitment.inputs[4] <== nonce;
    note <== commitment.out;
}
component main {public [scope,prior,amount]} = Withdrawal();
