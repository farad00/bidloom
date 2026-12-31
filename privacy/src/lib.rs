#![no_std]
use soroban_sdk::{
    contracttype, vec, BytesN, Env, Vec,
    crypto::bn254::{Bn254G1Affine as G1, Bn254G2Affine as G2, Fr},
};
#[cfg(not(any(feature="auction",feature="pool")))]
use soroban_sdk::{contract, contractimpl};

#[contracttype]
#[derive(Clone)]
pub struct VerificationKey {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    pub ic: Vec<BytesN<64>>,
}

#[contracttype]
pub struct Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

#[cfg(feature = "auction")]
mod auction;

#[cfg(not(any(feature="auction",feature="pool")))]
#[contract]
pub struct BatchVerifier;

#[cfg(not(any(feature="auction",feature="pool")))]
#[contractimpl]
impl BatchVerifier {
    // A deployment pins exactly one key. Clients must authenticate the deployment.
    pub fn __constructor(env: Env, vk: VerificationKey) {
        assert_eq!(vk.ic.len(), 8);
        let zero1 = BytesN::from_array(&env, &[0;64]);
        let zero2 = BytesN::from_array(&env, &[0;128]);
        assert!(vk.alpha != zero1 && vk.ic.iter().all(|point| point != zero1));
        assert!(vk.beta != zero2 && vk.gamma != zero2 && vk.delta != zero2);
        env.storage().instance().set(&0u32, &vk);
    }

    // Public inputs: bid[0..2], note[0..2], raised, scope[0..2].
    // This predicate cannot move assets or consume a proof.
    pub fn verify(env: Env, proof: Proof, signals: Vec<BytesN<32>>) -> bool {
        let vk: VerificationKey = env.storage().instance().get(&0u32).unwrap();
        check(env, vk, proof, signals)
    }
}

fn check(env: Env, vk: VerificationKey, proof: Proof, signals: Vec<BytesN<32>>) -> bool {
        if signals.len() != 7 || signals.get(5) == signals.get(6) {
            return false;
        }
        verify_inputs(env,vk,proof,signals)
}

fn verify_inputs(env: Env, vk: VerificationKey, proof: Proof, signals: Vec<BytesN<32>>) -> bool {
        if vk.ic.len() != signals.len()+1 { return false; }
        if proof.a == BytesN::from_array(&env, &[0;64])
            || proof.b == BytesN::from_array(&env, &[0;128])
            || proof.c == BytesN::from_array(&env, &[0;64]) {
            return false;
        }
        let bn = env.crypto().bn254();
        let mut acc = G1::from_bytes(vk.ic.get(0).unwrap());
        for (i, input) in signals.iter().enumerate() {
            let scalar = Fr::from_bytes(input.clone());
            if scalar.to_bytes() != input {
                return false;
            }
            let point = G1::from_bytes(vk.ic.get(i as u32 + 1).unwrap());
            acc = bn.g1_add(&acc, &bn.g1_mul(&point, &scalar));
        }
        bn.pairing_check(
            vec![&env, -G1::from_bytes(proof.a), G1::from_bytes(vk.alpha), acc, G1::from_bytes(proof.c)],
            vec![&env, G2::from_bytes(proof.b), G2::from_bytes(vk.beta), G2::from_bytes(vk.gamma), G2::from_bytes(vk.delta)],
        )
    }

#[cfg(all(test,not(any(feature="auction",feature="pool"))))]
mod tests {
    extern crate std;
    use super::*;
    fn take<const N: usize>(e: &Env, bytes: &mut &[u8]) -> BytesN<N> {
        let (front, rest) = bytes.split_at(N);
        *bytes = rest;
        BytesN::from_array(e, front.try_into().unwrap())
    }
    #[test]
    fn reject_invalid_signals_before_pairing() {
        let env = Env::default();
        let zero = BytesN::from_array(&env, &[0; 32]);
        // These placeholders must never be used for pairing in the preflight tests.
        let point = BytesN::from_array(&env, &[1; 64]);
        let second = BytesN::from_array(&env, &[1; 128]);
        let mut ic = Vec::new(&env);
        for _ in 0..8 { ic.push_back(point.clone()); }
        let vk = VerificationKey {
            alpha: point.clone(), beta: second.clone(), gamma: second.clone(),
            delta: second.clone(), ic,
        };
        let id = env.register(BatchVerifier, (vk,));
        let client = BatchVerifierClient::new(&env, &id);
        let proof = Proof { a: point.clone(), b: second, c: point };
        let mut inputs = Vec::new(&env);
        assert!(!client.verify(&proof, &inputs));
        for _ in 0..7 { inputs.push_back(zero.clone()); }
        assert!(!client.verify(&proof, &inputs));
        inputs.set(6, BytesN::from_array(&env, &[1;32]));
        inputs.set(0, BytesN::from_array(&env, &[255;32]));
        assert!(!client.verify(&proof, &inputs));
        inputs.set(0,zero);
        let empty = Proof { a: BytesN::from_array(&env,&[0;64]), ..proof };
        assert!(!client.verify(&empty,&inputs));
    }
    #[test]
    #[ignore = "requires the newly generated proof.bin"]
    fn verify_generated_batch() {
        let packet = std::fs::read("target/zk/proof.bin").unwrap();
        let mut bytes = packet.as_slice();
        let env = Env::default();
        let mut vk = VerificationKey {
            alpha: take(&env, &mut bytes),
            beta: take(&env, &mut bytes),
            gamma: take(&env, &mut bytes),
            delta: take(&env, &mut bytes),
            ic: Vec::new(&env),
        };
        for _ in 0..8 { vk.ic.push_back(take(&env, &mut bytes)); }
        let proof = Proof {
            a: take(&env, &mut bytes),
            b: take(&env, &mut bytes),
            c: take(&env, &mut bytes),
        };
        let mut signals = Vec::new(&env);
        for _ in 0..7 { signals.push_back(take(&env, &mut bytes)); }
        assert!(bytes.is_empty());
        let id = match std::env::var_os("VEIL_VERIFIER_WASM") {
            Some(path) => {
                let wasm = std::fs::read(path).unwrap();
                env.register(wasm.as_slice(), (vk,))
            }
            None => env.register(BatchVerifier, (vk,)),
        };
        let client = BatchVerifierClient::new(&env,&id);
        assert!(client.verify(&proof,&signals));
        for i in 0..7 {
            let mut changed = signals.clone();
            changed.set(i,BytesN::from_array(&env,&[0;32]));
            assert!(!client.verify(&proof,&changed));
        }
        signals.set(0,BytesN::from_array(&env,&[255;32]));
        assert!(!client.verify(&proof,&signals));
    }
}

#[cfg(feature="pool")]
mod pool;
