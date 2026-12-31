import {coordinator} from '../privacy/local-coordinator.mjs'
import {defineConfig} from 'vite'

// Keep only public fixtures available outside the web root.
export default defineConfig({
 plugins:[{name:'bidloom-testnet',apply:'serve',configureServer(server){server.middlewares.use(coordinator)}}],
 cacheDir:'../node_modules/.veil-vite',
 server:{fs:{deny:['.env','.env.*','*.{crt,pem,dpapi}','**/.git/**','**/privacy/target/**','**/.stellar/**','**/.soroban/**']}}
})
