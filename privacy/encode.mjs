import {readFileSync,writeFileSync} from 'node:fs'
import {encodePacket} from './packet.mjs'
const dir='privacy/target/zk/'
writeFileSync(dir+'proof.bin',encodePacket(JSON.parse(readFileSync(dir+'receipt.json'))))
