function accessIssue(error){
 const detail=String(error?.message||error||'')
 const suffix=Number.isInteger(error?.code)?' (code '+error.code+')':''
 if(/denied|reject|declin|cancel/i.test(detail))return 'Varial reported a declined or cancelled request. Retry to connect.'+suffix
 if(/locked|unlock/i.test(detail))return 'Open Varial, unlock your wallet and retry.'+suffix
 if(/pending|already open|in progress/i.test(detail))return 'A request is already open. Check the Varial window before retrying.'+suffix
 if(!error)return 'Varial returned no address. Open the extension in this browser, select an account and retry.'
 return 'Varial could not share an address. Check site access for this tab and retry.'+suffix
}

async function readWallet(read){
 let timer
 try{
  const result=await Promise.race([read(),new Promise(resolve=>{timer=setTimeout(resolve,1500)})])
  if(!result?.error)return result
 }catch{
  // Access may still need to be requested.
 }finally{clearTimeout(timer)}
}

async function authorizedAddress(api){
 return (await readWallet(api.getAddress))?.address
}

export function walletPicker(doc,api){
 const el=id=>doc.getElementById(id)
 const dialog=el('walletDialog'),pick=el('pickVarial'),scan=el('scanWallets')
 const status=el('walletStatus'),badge=el('varialState')
 let generation=0,resolveChoice,timer,allowed,alternate=false
 function display(label,message,state){
  badge.textContent=label
  status.textContent=message
  dialog.dataset.state=state
  scan.disabled=state==='waiting'
  pick.disabled=!['ready','error'].includes(state)
  const fix=el('localhostFix')
  fix.hidden=!(doc.location?.hostname==='127.0.0.1' && ['missing','error'].includes(state))
  if(!fix.hidden){
   const url=new URL(doc.location.href)
   url.hostname='localhost'
   fix.href=url.href
  }
 }
 function finish(address){
  generation++
  clearTimeout(timer)
  const done=resolveChoice
  resolveChoice=null
  if(dialog.open)dialog.close()
  done?.(address)
 }
 function begin(ms,timeout){
  const attempt=++generation
  clearTimeout(timer)
  timer=setTimeout(()=>{
   if(generation!==attempt)return
   generation++
   timeout()
  },ms)
  return attempt
 }
 function missing(){
  display('Not detected',doc.location?.hostname==='127.0.0.1'
   ?'Try localhost for Varial. Save any bid backups first. Browser storage is separate for each address.'
   :'Reload this tab after installing Varial. Check that the extension has access to this site, then refresh the list.','missing')
 }
 async function detect(){
  allowed=undefined
  alternate=false
  const attempt=begin(3500,missing)
  display('Checking…','Looking for Varial in this browser.','checking')
  try{
   const info=await api.isConnected()
   if(attempt!==generation)return
   clearTimeout(timer)
   if(!info.isConnected||info.error)return missing()
   const permission=api.isAllowed?await readWallet(api.isAllowed):null
   if(attempt!==generation)return
   allowed=permission?.isAllowed
   display(allowed?'Reconnect':api.setAllowed&&allowed===false?'Allow access':'Detected',allowed?'This site has permission. Choose Varial to reconnect.':'Select your account and Stellar Testnet in Varial, then choose Varial here to share your public address.','ready')
  }catch{if(attempt===generation){clearTimeout(timer);missing()}}
 }
 pick.onclick=async()=>{
  if(!dialog.open||pick.disabled)return
  const attempt=begin(60000,()=>display('Retry','No response from Varial. Check the extension for a pending request, then retry.','error'))
  display('Checking','Checking existing access in Varial.','waiting')
  try{
   let address=allowed!==false&&api.getAddress?await authorizedAddress(api):null
   if(attempt!==generation)return
   if(!address){
    display('Waiting','Approve the connection in Varial. Check the extension icon if no window opens.','waiting')
    let result
    const separate=allowed===false&&api.setAllowed&&!alternate
    try{
     result=separate?await api.setAllowed():await api.requestAccess()
    }catch(error){throw Error(accessIssue(error))}
    if(attempt!==generation)return
    if(result?.error)throw Error(accessIssue(result.error))
    if(separate){
     if(result?.isAllowed!==true){
      alternate=true
      throw Error('Varial did not confirm site access. Select the invited account on Stellar Testnet, then retry to request its address.')
     }
     allowed=true
    }
    address=result?.address||await authorizedAddress(api)
    if(attempt!==generation)return
    if(!address&&api.isAllowed){
     const permission=separate?{isAllowed:true}:await readWallet(api.isAllowed)
     if(attempt!==generation)return
     allowed=permission?.isAllowed
     if(allowed===false){
      alternate=false
      throw Error('Varial has not granted access for this account and network. Select Stellar Testnet in Varial, then retry.')
     }
     if(allowed===true){
      display('Checking','Site access granted. Waiting for the selected account in Varial.','waiting')
      for(const delay of [300,700,1500]){
       await new Promise(resolve=>setTimeout(resolve,delay))
       if(attempt!==generation)return
       address=await authorizedAddress(api)
       if(attempt!==generation)return
       if(address)break
      }
      if(!address)throw Error('Site access granted, but Varial has no active address here. Check the account in this browser profile or copy the link to the browser you used before.')
     }
    }
    if(!address)throw Error(accessIssue())
   }
   clearTimeout(timer)
   display('Checking…','Checking the network selected in Varial.','waiting')
   timer=setTimeout(()=>{
    if(attempt!==generation)return
    generation++
    display('Retry','Could not read the network. Select Stellar Testnet in Varial and retry.','error')
   },8000)
   await api.network()
   if(attempt===generation)finish(address)
  }catch(error){
   if(attempt!==generation)return
   clearTimeout(timer)
   display(alternate?'Request address':'Retry',error.message||'Could not connect to Varial. Please try again.','error')
  }
 }
 scan.onclick=detect
 el('walletClose').onclick=()=>finish(null)
 dialog.oncancel=event=>{event.preventDefault();finish(null)}
 dialog.onclick=event=>{if(event.target===dialog)finish(null)}
 dialog.onclose=()=>{if(!dialog.open&&resolveChoice)finish(null)}
 el('copyPage').onclick=async()=>{
  const current=generation
  try{
   await navigator.clipboard.writeText(location.href)
   if(current===generation)status.textContent=['localhost','127.0.0.1'].includes(location.hostname)
    ?'Copied. This local link only works on this computer.':'Page link copied.'
  }catch{if(current===generation)status.textContent='Copy the page address from your browser.'}
 }
 return function choose(){
  if(dialog.open)return Promise.resolve(null)
  return new Promise(resolve=>{
   resolveChoice=resolve
   dialog.showModal()
   detect()
  })
 }
}
