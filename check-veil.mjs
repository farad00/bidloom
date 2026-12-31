import './web/factory.js'

// Keep the same browser origin for locally stored bids and reveal backups.
const options = {redirect:'error', signal:AbortSignal.timeout(2000)}
try {
  const home = await fetch('http://localhost:4193/', options)
  const html = await home.text()
  if (!home.ok || !html.includes('<title>Bidloom') || !html.includes('/@vite/client')) throw Error()
  const config = await fetch('http://localhost:4193/factory.js', options)
  const id = globalThis.VEIL_FACTORY
  if (!id || !config.ok || !(await config.text()).includes(id)) throw Error()
} catch {
  // Let Vite bind the default port.
  process.exitCode = 1
}
