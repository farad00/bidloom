import {rolldown} from 'rolldown'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const read=f=>readFileSync(f,'utf8')
const bundle=await rolldown({input:'web/network.js',platform:'browser',
 resolve:{alias:{buffer:resolve('node_modules/buffer/index.js')}},
 transform:{define:{'process.env.NODE_ENV':'"production"','process.env.NODE_DEBUG':'undefined'}},
 plugins:[{name:'public',load(id){
 if(id.endsWith('invitation.mjs'))return 'export const invitation=null'
 if(/[\\/]invite\.mjs$/.test(id))return 'export function invitePage(){location.hash="proof"}'
 }}]})
const {output}=await bundle.generate({format:'es',codeSplitting:false,minify:true,sourcemap:false})
await bundle.close()
assert.equal(output.length,1)
let doc=read('web/index.html').replace(/<link rel="stylesheet" href="\.\/([\w-]+\.css)">/g,(_,file)=>'<style>'+read('web/'+file)+'</style>')
const scene=doc.split('<script>')[1].split('</script>')[0]
const code=(scene+'\n;'+output[0].code).replace(/\r\n?/g,'\n')
assert(!/CCC2KZDD|GA3RJNSG|\.dpapi|BEGIN PRIVATE KEY|<\/script/i.test(code))
const sri=createHash('sha384').update(code).digest('base64')
doc=doc.replace(/<script>[\s\S]*?<\/script>\s*<script type=module src="\.\/network.js"><\/script>/,()=>'<script type=module>'+code+'</script>')
doc=doc.replace('<title>',`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha384-${sri}' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data:; connect-src https://soroban-testnet.stellar.org https://friendbot.stellar.org; base-uri 'none'; form-action 'none'"><title>`)
assert(doc.includes('swapStage')&&!doc.includes('src="./network.js"'))
writeFileSync('submission/Bidloom-Swap.html',doc)
writeFileSync('submission/Bidloom-Explore.html',doc)
console.log('Standalone swap',doc.length)
