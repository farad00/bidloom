import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const html=read('submission/review/index.html')
const script=read('submission/review/app.js')

test('reviewer ships all page styles and requires only one external asset',()=>{
 for(const name of ['portfolio','wallet','analytics','bidloom']){
  assert.ok(html.includes('<style>'+read('web/'+name+'.css')+'</style>'),name)
 }
 const refs=[...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(m=>m[1].split('?')[0])
 assert.deepEqual(refs,['#chain','./app.js'])
})

test('reviewer pins its actual bundle and excludes wallet-only actions',()=>{
 const digest=createHash('sha384').update(script).digest('base64')
 assert.ok(html.includes('integrity="sha384-'+digest+'"'))
 assert.match(script,/Verify trade proofs/)
 assert.match(script,/Verify proofs/)
 assert.doesNotMatch(script,/Open VCLM allocations|showOpenFilePicker|requestAccess\(|varialwallet/i)
})

test('single-file Bidloom preview pins its script after browser newline normalization',()=>{
 const page=read('submission/Bidloom.html').replace(/\r\n?/g,'\n')
 const [head,body]=page.split('<script type=module>')
 const inline=body.split('</script>')[0]
 assert.equal(inline,script)
 assert.ok(head.includes("script-src 'sha384-"+createHash('sha384').update(inline).digest('base64')+"'"))
 assert.match(head,/id="skip" class="skip" href="#chain"/)
 assert.match(head,/id=chain tabindex="-1" aria-labelledby="sectionTitle"/)
 assert.match(head,/<title>Bidloom/)
 assert.doesNotMatch(head,/src=|<link rel="stylesheet"/)
})
