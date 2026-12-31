export {pages,imports}
import {readFileSync,readdirSync} from 'node:fs'
import {extname} from 'node:path'

// Serve only public browser modules, cached dependencies and the three public receipts.
// No compiler, child processes, filesystem routes or outbound requests.
const pages=new Map()
const types={'.woff2':'font/woff2','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.zkey':'application/octet-stream','':'text/plain'}
function add(route,file){
 pages.set(route,[types[extname(file)],readFileSync(file)])
}
for(const file of readdirSync('web')){
 if(extname(file)&&types[extname(file)]&&file!=='vite.config.mjs')add('/'+file,'web/'+file)
}
for(const name of ['claims','settlement','escrow']){
 const file='privacy/fixtures/testnet-'+name+'.json'
 add('/'+file,file)
}
const imports={}
const cache='node_modules/.veil-vite/deps/'
for(const name of ['@stellar/freighter-api','@stellar/stellar-sdk','buffer','lightweight-charts']){
 const file=name.replace('/','_')+'.js'
 imports[name]='/deps/'+file
 add(imports[name],cache+file)
}
for(const file of readdirSync(cache))if(/^chunk-[\w-]+\.js$/.test(file))add('/deps/'+file,cache+file)
for(const lib of ['curves','hashes']){
 const prefix='@noble/'+lib+'/'
 imports[prefix]='/deps/'+prefix
 for(const folder of ['',...(lib==='curves'?['abstract/']:[])]){
  const dir='node_modules/'+prefix+'esm/'+folder
  for(const file of readdirSync(dir))if(file.endsWith('.js')){const route=imports[prefix]+folder+file;add(route,dir+file);pages.set(route.slice(0,-3),pages.get(route))}
 }
}
// Vite's cached CommonJS bundles expose only default exports to native ESM.
for(const [name,names] of Object.entries({
 '@stellar/stellar-sdk':'Address,Asset,Contract,Keypair,Networks,TransactionBuilder,rpc,nativeToScVal,scValToNative,xdr,StrKey',
 '@stellar/freighter-api':'isAllowed,setAllowed,isConnected,requestAccess,getNetworkDetails,signTransaction,getAddress',
 buffer:'Buffer'
})){
 const route=imports[name]
 imports[name]=route+'.mjs'
 pages.set(imports[name],['text/javascript','import api from '+JSON.stringify(route)+';export const {'+names+'}=api;'])
}
const html=readFileSync('web/index.html','utf8').replace('<script type=module','<script type="importmap">'+JSON.stringify({imports})+'</script><script type=module')
pages.set('/',['text/html',html])

for(const name of ['snarkjs.min.js','withdraw.wasm','withdraw.zkey','COPYING'])add('/prover/'+name,'web/public/prover/'+name)
