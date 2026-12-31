import {fileURLToPath} from 'node:url'
import {rolldown} from 'rolldown'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const dir='submission/review/'
mkdirSync(dir,{recursive:true})
const read=f=>readFileSync(f,'utf8')
const save=(name,s)=>writeFileSync(dir+name,s)
const bundle=await rolldown({input:'web/reviewer.mjs',platform:'browser',
 resolve:{alias:{buffer:fileURLToPath(import.meta.resolve('buffer/index.js'))}},
 transform:{define:{'process.env.NODE_ENV':'"production"','process.env.NODE_DEBUG':'undefined'}},
 plugins:[{name:'review',load(id){
  if(id.endsWith('claims.mjs')&&!id.endsWith('verify-claims.mjs'))return read(id).replace(/.*Open VCLM allocations.*\n/,'')
  if(id.endsWith('analytics.mjs'))return read(id).replace("'Trade ","'View ")
 }}]})
const {output}=await bundle.generate({format:'es',codeSplitting:false,minify:true,sourcemap:false})
await bundle.close()
assert.equal(output.length,1)
const app=output[0].code
assert(!/showOpenFilePicker|requestAccess\(|varialwallet|\.dpapi|BEGIN PRIVATE KEY|wallet-invite|S[A-Z2-7]{55}\b|PRIVATE_INVITATION_PLACEHOLDER/.test(app))
for(const path of Object.keys(output[0].modules))assert(!/freighter-api|wallet-batch|web[\\/](network\.js|invite\.mjs|wallet\.mjs|recovery\.mjs)/.test(path),path)
const html=read('web/index.html')
const scene=html.split('<script>')[1].split('</script>')[0].replace(/\r\n?/g,'\n')
const code=app+'\n;{const art=document.getElementById("art");'+scene+'}\n'
assert(!code.includes('showOpenFilePicker'))
const sri='sha384-'+createHash('sha384').update(code).digest('base64')
const policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src data:; connect-src https://soroban-testnet.stellar.org; base-uri 'none'; form-action 'none'; object-src 'none'"
const top=html.slice(0,html.indexOf('<header>')).replace(/<title>.*?<\/title>/,'<title>Bidloom | Stellar Testnet proof explorer</title><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="'+policy+'">')
// Keep the reviewer page portable when only index.html and app.js are deployed.
const styled=top.replace(/url\(\.\/(inter|space-grotesk)\.woff2\)/g,(_,family)=>
 'url(data:font/woff2;base64,'+readFileSync('web/'+family+'.woff2').toString('base64')+')'
).replace(/<link rel="stylesheet" href="\.\/([\w-]+\.css)">/g,(_,name)=>{
 const css=read('web/'+name)
 assert(css.trim()&&!/<\/style|@import|url\s*\(/i.test(css),name)
 return '<style>'+css+'</style>'
})
assert(!/<link\b[^>]*stylesheet/i.test(styled),'Unbundled reviewer stylesheet')
save('index.html',styled+`
<header>${html.match(/<b class=logo>.*?<\/b>/)[0]}<nav id=mainNav aria-label="Main"><button id=proof>Proofs</button><button id=pairs>Pairs</button><button id=analytics>Analytics</button></nav><span id=network>Stellar Testnet</span></header>
<main><section class=hero><canvas id=art width=1400 height=560 aria-hidden=true></canvas>
<small>PROOF EXPLORER</small><h1>Verify the <i>trades.</i></h1>
<p>Check the recorded swaps and payouts on this device. No wallet needed.</p></section>
<section id=chain tabindex="-1" aria-labelledby="sectionTitle"><div class="row bar"><h2 id=sectionTitle>Privacy proofs</h2><button class=push id=reload>Refresh</button></div>
<p id=status role=status></p><div id=ops></div></section></main>
<footer id=footer>Bidloom · Independent Testnet demo · No real funds</footer>
<script type=module src="./app.js?v=${sri.slice(7,19).replace(/[^a-z0-9]/gi,'')}" integrity="${sri}"></script></html>`)
save('app.js',code)
// A single-file, read-only preview for reviewers without a local server.
assert(!/<\/script/i.test(code))
const preview=read(dir+'index.html').replace("script-src 'self'", "script-src '"+sri+"'")
 .replace(/<script type=module src=[^>]+><\/script>/,()=>'<script type=module>'+code+'</script>')
writeFileSync('submission/Bidloom.html',preview)
for(const name of ['price.js','recovery.js','invite.js'])save(name,'// Retired module. The read-only explorer uses a single bundle.\nexport {};\n')
save('README.md',`# Bidloom | Stellar Testnet proof explorer

This public build is read-only. No wallet connection, transaction signing, account login, software installation or file access is required. The site reads public records from Stellar Testnet and provides external links to Stellar Expert.

## Reviewer walkthrough

1. Open Proof and select Verify trade proofs. Check both swaps and all eight payouts.
2. Select Verify proofs in the VCLM section to check the auction settlement and two withdrawals. Historical receipts and live ledger checks have separate results.
3. Open Pairs for current reserves and market charts. Analytics shows indexed activity and transaction links.

The coordinator knew the individual orders. Addresses, totals, withdrawals and refunds are public. Refunds may reveal order sizes. These proofs demonstrate settlement on Testnet. They do not guarantee anonymity.

This folder contains the read-only build. Historical calculators are unused by this build. No private invitations, trader keys or operator services are included.
`)
console.log(code.length,sri)

