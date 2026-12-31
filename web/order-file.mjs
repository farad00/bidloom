export const filename='Veil-Order.json'
const check=(ok)=>{if(!ok)throw Error('Choose the original Veil-Order.json for this round.')}
export function readExchange(data){
 check(data?.version==='veil-wallet-order-v1'&&Array.isArray(data.records)&&data.records.length<=50)
 check(data.records.every(r=>/^[0-9a-f]{64}$/.test(r.order)&&/^[A-Za-z0-9+/]{512}$/.test(r.encrypted)))
 check(data.invite?.accounts?.length===4&&typeof data.invite.publicKey==='string')
 return data
}
export async function loadExchange(handle){
 check(handle.name===filename)
 const f=await handle.getFile()
 check(f.size<65536)
 return readExchange(JSON.parse(await f.text()))
}
export async function saveExchange(handle,invite,order,encrypted){
 if(await handle.requestPermission({mode:'readwrite'})!=='granted')throw Error('File access declined. Nothing signed.')
 const out=await handle.createWritable({mode:'exclusive'})
 try{
  const file=await loadExchange(handle)
  check(JSON.stringify(file.invite)===JSON.stringify(invite))
  if(!file.records.some(r=>r.order===order))file.records.push({order,encrypted})
  await out.write(JSON.stringify(readExchange(file)))
  await out.close()
 }catch(e){await out.abort().catch(()=>{});throw e}
 const saved=await loadExchange(handle)
 check(saved.records.some(r=>r.order===order&&r.encrypted===encrypted))
}
