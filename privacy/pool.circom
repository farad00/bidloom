pragma circom 2.2.0;
include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";

// Four same-side orders backed by equal deposits. The host must recompute
// scopes and reserves, compare registered commitments and execute exactly
// one swap with the public totals in the same transaction.
template FloorRatio(bits) {
    signal input numerator;
    signal input denominator;
    signal output result;
    result <-- numerator \ denominator;
    component quotient = Num2Bits(54);
    quotient.in <== result;
    signal remainder <== numerator - result * denominator;
    component rem = Num2Bits(bits);
    rem.in <== remainder;
    component diff = Num2Bits(bits);
    diff.in <== denominator - remainder - 1;
}
template Positive() {
    signal input value;
    component lo = Num2Bits(54);
    component hi = Num2Bits(54);
    lo.in <== value-1;
    hi.in <== 10000000000000000-value;
}
template PoolBatch(){
    signal input scope[4];
    signal input deposit;
    signal input x;
    signal input y;
    signal input size[4];
    signal input minimum[4];
    signal input nonce[4];
    signal output order[4];
    signal output note[4];
    signal output total;
    signal output outputTotal;

    component cap = Positive();
    cap.value <== deposit;
    component inReserve = Positive();
    component outReserve = Positive();
    inReserve.value <== x;
    outReserve.value <== y;
    signal prefix[5];
    prefix[0] <== 0;
    component sizes[4];
    component bounds[4];
    component limits[4];
    component salts[4];
    component seals[4];
    for(var i=0;i<4;i++){
        sizes[i] = Positive();
        sizes[i].value <== size[i];
        bounds[i] = Num2Bits(54);
        bounds[i].in <== deposit-size[i];
        limits[i] = Positive();
        limits[i].value <== minimum[i];
        salts[i] = Num2Bits(248);
        salts[i].in <== nonce[i];
        seals[i] = Poseidon(6);
        seals[i].inputs[0] <== 3;
        seals[i].inputs[1] <== scope[i];
        seals[i].inputs[2] <== deposit;
        seals[i].inputs[3] <== size[i];
        seals[i].inputs[4] <== minimum[i];
        seals[i].inputs[5] <== nonce[i];
        order[i] <== seals[i].out;
        prefix[i+1] <== prefix[i]+size[i];
    }
    total <== prefix[4];
    component room = Num2Bits(54);
    room.in <== 10000000000000000-x-total;
    component pool = FloorRatio(68);
    pool.numerator <== y * (total*9975);
    pool.denominator <== x*10000+total*9975;
    outputTotal <== pool.result;
    signal cumulative[5];
    cumulative[0] <== 0;
    cumulative[4] <== outputTotal;
    component split[3];
    for(var j=0;j<3;j++){
        split[j] = FloorRatio(54);
        split[j].numerator <== prefix[j+1]*outputTotal;
        split[j].denominator <== total;
        cumulative[j+1] <== split[j].result;
    }
    component slippage[4];
    component notes[4];
    signal received[4];
    for(var k=0;k<4;k++){
        received[k] <== cumulative[k+1]-cumulative[k];
        slippage[k] = Num2Bits(54);
        slippage[k].in <== received[k]-minimum[k];
        notes[k] = Poseidon(5);
        notes[k].inputs[0] <== 4;
        notes[k].inputs[1] <== scope[k];
        notes[k].inputs[2] <== received[k];
        notes[k].inputs[3] <== deposit-size[k];
        notes[k].inputs[4] <== nonce[k];
        note[k] <== notes[k].out;
    }
}
component main {public [scope,deposit,x,y]} = PoolBatch();
