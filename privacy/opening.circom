pragma circom 2.2.0;
include "circomlib/circuits/poseidon.circom";

// Local calculator only. These values never need to be sent to a verifier.
template Opening() {
    signal input scope;
    signal input lots;
    signal input nonce;
    signal input paid;
    signal output bid;
    signal output note;
    component seal = Poseidon(4);
    seal.inputs[0] <== 1;
    seal.inputs[1] <== scope;
    seal.inputs[2] <== lots;
    seal.inputs[3] <== nonce;
    bid <== seal.out;
    component payout = Poseidon(5);
    payout.inputs[0] <== 2;
    payout.inputs[1] <== scope;
    payout.inputs[2] <== paid*1000000;
    payout.inputs[3] <== 1000000000-paid;
    payout.inputs[4] <== nonce;
    note <== payout.out;
}
component main = Opening();
