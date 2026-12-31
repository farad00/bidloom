import {pages,imports} from './preview-assets.mjs'
import {SourceTextModule,SyntheticModule} from 'node:vm'
import assert from 'node:assert/strict'
const modules=new Map()
function load(path){
 if(modules.has(path))return modules.get(path)
 assert(pages.has(path),'Module missing '+path)
 const [type,src]=pages.get(path)
 const mod=type==='application/json'?new SyntheticModule(['default'],function(){this.setExport('default',JSON.parse(src))},{identifier:path}):new SourceTextModule(String(src),{identifier:path})
 modules.set(path,mod)
 return mod
}
function resolve(spec,parent){
 const key=Object.keys(imports).find(k=>spec===k||k.endsWith('/')&&spec.startsWith(k))
 return load(new URL(key?spec.replace(key,imports[key]):spec,'http://localhost'+parent.identifier).pathname)
}
for(const path of ['/network.js','/verify-claims.mjs','/recovery.mjs','/price.mjs','/registration.mjs','/invite.mjs']){
 const mod=load(path)
 if(mod.status==='unlinked')await mod.link(resolve)
 assert.equal(mod.status,'linked')
}
assert(pages.has('/opening.wasm'))
assert(![...pages.keys()].some(p=>p.includes('target')||p.endsWith('.dpapi')))
console.log('Linked',modules.size,'browser modules offline')
