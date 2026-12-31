pragma circom 2.2.0;
include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";

// A batch of exactly two ordered, fixed-deposit bids. Monetary values in stroops.
template Batch() {
    signal input scope[2];
    signal input lots[2];
    signal input nonce[2];
    signal output bid[2];
    signal output note[2];
    signal output raised;
    component seals[2];
    component notes[2];
    component min[2];
    component max[2];
    component random[2];
    for(var i=0;i<2;i++){
        min[i] = Num2Bits(7);
        min[i].in <== lots[i]-1;
        max[i] = Num2Bits(7);
        max[i].in <== 100-lots[i];
        random[i] = Num2Bits(248);
        random[i].in <== nonce[i];
        seals[i] = Poseidon(4);
        seals[i].inputs[0] <== 1;
        seals[i].inputs[1] <== scope[i];
        seals[i].inputs[2] <== lots[i];
        seals[i].inputs[3] <== nonce[i];
        bid[i] <== seals[i].out;
    }
    signal total <== lots[0]+lots[1];
    component small = LessThan(8);
    small.in[0] <== total;
    small.in[1] <== 100;
    signal divisor <== total+small.out*(100-total);
    raised <== (total+100-divisor)*10000000;
    signal paid[2];
    paid[0] <-- (lots[0]*1000000000) \ divisor;
    component bound = Num2Bits(30);
    bound.in <== paid[0];
    signal remainder <== lots[0]*1000000000-paid[0]*divisor;
    component rem = Num2Bits(8);
    rem.in <== remainder;
    component diff = Num2Bits(8);
    diff.in <== divisor-1-remainder;
    paid[1] <== raised-paid[0];
    for(var j=0;j<2;j++){
        notes[j] = Poseidon(5);
        notes[j].inputs[0] <== 2;
        notes[j].inputs[1] <== scope[j];
        notes[j].inputs[2] <== paid[j]*1000000;
        notes[j].inputs[3] <== 1000000000-paid[j];
        notes[j].inputs[4] <== nonce[j];
        note[j] <== notes[j].out;
    }
}
component main {public [scope]} = Batch();
