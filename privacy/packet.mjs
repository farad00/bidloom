export function encodePacket({vk,proof,publicSignals},count=7){
const field=n=>Buffer.from(BigInt(n).toString(16).padStart(64,'0'),'hex')
const g1=([x,y])=>Buffer.concat([field(x),field(y)])
const g2=([x,y])=>Buffer.concat([field(x[1]),field(x[0]),field(y[1]),field(y[0])])
if(![4,7,17].includes(count)||vk.protocol!=='groth16'||vk.curve!=='bn128'||vk.IC.length!==count+1||publicSignals.length!==count)throw Error('Unexpected key')
const packet=Buffer.concat([
 g1(vk.vk_alpha_1),g2(vk.vk_beta_2),g2(vk.vk_gamma_2),g2(vk.vk_delta_2),
 ...vk.IC.map(g1),g1(proof.pi_a),g2(proof.pi_b),g1(proof.pi_c),...publicSignals.map(field)
])
if(packet.length!==768+96*count)throw Error('Unexpected length')
return packet
}
