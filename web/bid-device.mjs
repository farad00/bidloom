// Only the encrypted file already checked against the registration is kept in memory.
// A refresh drops the reference. Never persist passwords or file handles.
let current
export function rememberBid({sale,account,slot,bid},text){
 try{if(JSON.parse(text)?.format!=='veil-reveal-v1')return}catch{return}
 current={sale,account,slot,bid,text}
}
export function savedBid({sale,account,slot},bid){
 return current && current.sale===sale && current.account===account &&
  current.slot===slot && current.bid===bid ? current.text : null
}
export function forgetBid(){current=undefined}

export async function readBackup(file){
 if(!file || file.size>16384)throw Error('Choose a Bidloom bid backup up to 16 KB.')
 return file.text()
}

export async function saveAndCheck(picker,name,text){
 const handle=await picker({
  suggestedName:name,
  types:[{description:'Encrypted Bidloom bid',accept:{'application/json':['.json']}}]
 })
 const writer=await handle.createWritable()
 try{await writer.write(text);await writer.close()}
 catch(error){try{await writer.abort()}catch{};throw error}
 const saved=await readBackup(await handle.getFile())
 if(saved!==text)throw Error('Saved backup does not match this bid.')
 return saved
}

// Switch explicitly between the current tab and a file, without silently falling
// back to the cached copy when an imported file is missing or invalid.
export function backupSource(parent,child,input,cached){
 const label=input.parentElement
 let useTab=!!cached
 if(cached){
  const toggle=child(parent,'button','Restore from another file','backupSwitch')
  toggle.type='button'
  label.hidden=true
  toggle.onclick=()=>{
   useTab=!useTab
   label.hidden=useTab
   input.value=''
   toggle.textContent=useTab?'Restore from another file':'Use bid saved in this tab'
   if(!useTab)input.focus()
  }
 }
 return ()=>useTab?{size:cached.length,text:async()=>cached}:input.files[0]
}
