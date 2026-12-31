const encode=s=>new TextEncoder().encode(s)
const pack=bytes=>btoa(String.fromCharCode(...bytes))
const unpack=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const format='veil-reveal-v1'
async function key(password,salt){
 const input=await crypto.subtle.importKey('raw',encode(password),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},input,
  {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function saveBid(record,password){
 if(!password)return JSON.stringify(record)
 if(password.length<12)throw Error('Use at least 12 characters for the backup password.')
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12))
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(password,salt),encode(JSON.stringify(record)))
 return JSON.stringify({format,salt:pack(salt),iv:pack(iv),data:pack(new Uint8Array(data))})
}
export async function openBid(raw,password,id,who){
 let record
 try{record=JSON.parse(raw)}catch{throw Error('Choose a valid Veil backup file.')}
 if(record?.format===format){
  if(!password)throw Error('Enter the password used when sealing this bid.')
  try{
   const salt=unpack(record.salt),iv=unpack(record.iv)
   if(salt.length!==16||iv.length!==12)throw Error()
   const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},await key(password,salt),unpack(record.data))
   record=JSON.parse(new TextDecoder().decode(plain))
  }catch{throw Error('Incorrect backup password or damaged file.')}
 }
 if(record?.id!==id||record.who!==who||!Number.isInteger(record.n)||record.n<1||record.n>100||!/^[0-9a-f]{64}$/i.test(record.salt))throw Error('Backup does not match this sale and wallet.')
 return record
}
