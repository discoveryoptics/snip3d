import { startServer } from './scripts/server.js'

const { url } = await startServer(process.env.PORT)
console.log('Snip3D  ' + url)
