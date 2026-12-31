import {createRequire} from 'node:module'
import fs from 'node:fs'
const require=createRequire(import.meta.url)
const {CircomRunner,bindings}=require('circom2')
fs.mkdirSync('privacy/target/zk',{recursive:true})
fs.writeFileSync('privacy/target/zk/package.json','{"type":"commonjs"}')
const modules=fs.existsSync('privacy/node_modules/circomlib')?'privacy/node_modules':'node_modules'
const circuit=process.argv[2]??'batch'
if(!['batch','opening','withdraw','pool','redeem','order'].includes(circuit))throw Error('Unknown circuit')
const runner=new CircomRunner({
 args:['privacy/'+circuit+'.circom','-l',modules,'--r1cs','--wasm','--O2','-o','privacy/target/zk'],
 env:{},preopens:{'.':'.'},bindings:{...bindings,fs,exit(code){process.exit(code)}}
})
await runner.execute(fs.readFileSync(require.resolve('circom2/circom.wasm')))


