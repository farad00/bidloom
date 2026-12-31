import {bidScope} from './bidder.mjs'
import {openBid,saveBid} from './backup.mjs'

const alg={name:'ECDH',namedCurve:'P-256'}
const encode=s=>new TextEncoder().encode(s)
const pack=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)))
const unpack=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
async function contextData(context,bid){
 const {sale,slot,account}=context
 if(!/^[0-9a-f]{64}$/.test(bid))throw Error('Invalid commitment')
 return encode('veil-allocation-v1|'+await bidScope(sale,slot,account)+'|'+bid)
}
async function derive(secret,peer,aad,usage){
 const publicKey=await crypto.subtle.importKey('raw',unpack(peer),alg,false,[])
 const bits=await crypto.subtle.deriveBits({name:'ECDH',public:publicKey},secret,256)
 const input=await crypto.subtle.importKey('raw',bits,'HKDF',false,['deriveKey'])
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:await crypto.subtle.digest('SHA-256',aad),info:encode('veil-allocation-v1')},input,{name:'AES-GCM',length:256},false,[usage])
}

// The bidder keeps the private delivery key inside the password-encrypted backup.
export async function prepareDelivery(context,backup,password){
 if(typeof password!=='string'||password.length<12)throw Error('Strong password required')
 const record=await openBid(backup,password,context.sale,context.account)
 if(record.version!=='batch-v1'||record.slot!==context.slot||record.deliveryKey)throw Error('Invalid or already prepared bid')
 const {recipient,deliveryKey}=await deliveryKeys()
 return {recipient,backup:await saveBid({...record,deliveryKey},password)}
}

export async function deliveryKeys(){
 const pair=await crypto.subtle.generateKey(alg,true,['deriveBits'])
 const deliveryKey=pack(await crypto.subtle.exportKey('pkcs8',pair.privateKey))
 const recipient=pack(await crypto.subtle.exportKey('raw',pair.publicKey))
 return {recipient,deliveryKey}
}

// The prover must obtain the public key from an authenticated bidder channel.
export async function sealAllocation(context,bid,recipient,paid){
 if(typeof paid!=='bigint'||paid<=0n||paid>1000000000n)throw Error('Invalid allocation')
 const additionalData=await contextData(context,bid)
 const pair=await crypto.subtle.generateKey(alg,true,['deriveBits'])
 const key=await derive(pair.privateKey,recipient,additionalData,'encrypt')
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const plain=new Uint8Array(8)
 new DataView(plain.buffer).setBigUint64(0,paid)
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,plain)
 return {version:1,sender:pack(await crypto.subtle.exportKey('raw',pair.publicKey)),iv:pack(iv),data:pack(data)}
}

export async function receiveAllocation(api,context,backup,password,round,envelope){
 const record=await openBid(backup,password,context.sale,context.account)
 const {slot}=context
 if(!record.deliveryKey||record.slot!==slot||envelope.version!==1||envelope.data?.length!==32||envelope.iv?.length!==16||envelope.sender?.length!==88)throw Error('Invalid allocation envelope')
 const additionalData=await contextData(context,round.bids[slot])
 const secret=await crypto.subtle.importKey('pkcs8',unpack(record.deliveryKey),alg,false,['deriveBits'])
 const key=await derive(secret,envelope.sender,additionalData,'decrypt')
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unpack(envelope.iv),additionalData},key,unpack(envelope.data))
 // Successful decryption alone does not authenticate the amount.
 return api.allocationBackup(context,backup,password,round,new DataView(plain).getBigUint64(0))
}

// Bind the return key to the registered Poseidon commitment, even if a file is relayed.
export async function deliveryNonce(random,recipient){
 if(unpack(random).length!==32||unpack(recipient).length!==65)throw Error('Invalid return key or randomness.')
 const digest=await crypto.subtle.digest('SHA-256',encode('veil-return-v1|'+random+'|'+recipient))
 return '00'+Array.from(new Uint8Array(digest,0,31),x=>x.toString(16).padStart(2,'0')).join('')
}

export async function prepareBoundBid(api,context,n,password){
 if(typeof password!=='string'||password.length<12)throw Error('Choose a backup password of at least 12 characters.')
 const {recipient,deliveryKey}=await deliveryKeys()
 const random=pack(crypto.getRandomValues(new Uint8Array(32)))
 const salt=await deliveryNonce(random,recipient)
 const bid=await api.commitment(context,n,salt)
 const record={id:context.sale,who:context.account,slot:context.slot,version:'batch-v1',n,salt,random,recipient,deliveryKey}
 return {bid,recipient,backup:await saveBid(record,password)}
}

async function submissionData({sale,slot,account},bid,prover){
 if(!/^[0-9a-f]{64}$/.test(bid)||prover?.length!==88)throw Error('Invalid round key.')
 return encode('veil-submission-v1|'+await bidScope(sale,slot,account)+'|'+bid+'|'+prover)
}

// Only the bid size, randomness and public reply key go into the fixed-width ciphertext.
export async function sealSubmission(api,context,bid,prover,backup,password){
 if(backup.length>16384||JSON.parse(backup)?.format!=='veil-reveal-v1')throw Error('Encrypted backup required.')
 const record=await openBid(backup,password,context.sale,context.account)
 const {n,random,recipient,salt}=record
 if(record.slot!==context.slot||record.version!=='batch-v1'||!record.deliveryKey||
    await deliveryNonce(random,recipient)!==salt||await api.commitment(context,n,salt)!==bid)throw Error('Backup does not match bid.')
 const additionalData=await submissionData(context,bid,prover)
 const pair=await crypto.subtle.generateKey(alg,true,['deriveBits'])
 const key=await derive(pair.privateKey,prover,additionalData,'encrypt')
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const plain=new Uint8Array([n,...unpack(random),...unpack(recipient)])
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,plain)
 return {version:'veil-submission-v1',sender:pack(await crypto.subtle.exportKey('raw',pair.publicKey)),iv:pack(iv),data:pack(data)}
}

// The coordinator supplies the on-chain commitment, never a commitment from the file.
export async function openSubmission(api,context,bid,prover,secret,envelope){
 if(envelope?.version!=='veil-submission-v1'||envelope.sender?.length!==88||envelope.iv?.length!==16||
    envelope.data?.length!==152||unpack(envelope.iv).length!==12)throw Error('Malformed submission.')
 const additionalData=await submissionData(context,bid,prover)
 const privateKey=await crypto.subtle.importKey('pkcs8',unpack(secret),alg,false,['deriveBits'])
 const key=await derive(privateKey,envelope.sender,additionalData,'decrypt')
 const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:unpack(envelope.iv),additionalData},key,unpack(envelope.data)))
 if(plain.length!==98)throw Error('Malformed submission.')
 const n=plain[0],recipient=pack(plain.slice(33))
 await crypto.subtle.importKey('raw',plain.slice(33),alg,false,[])
 const salt=await deliveryNonce(pack(plain.slice(1,33)),recipient)
 if(await api.commitment(context,n,salt)!==bid)throw Error('Submission does not match the registered bid.')
 return {lots:n,nonce:BigInt('0x'+salt),recipient}
}
