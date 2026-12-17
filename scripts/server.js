import http from 'node:http'
import { once } from 'node:events'
import { open } from 'node:fs/promises'
import { extname } from 'node:path'
import { pipeline } from 'node:stream/promises'

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.step': 'model/step',
  '.txt': 'text/plain; charset=utf-8',
}

// Only serve the browser bundle and its assets. Keep local CAD files outside the web root.
function assetPath(file) {
  if (!/^[\w-]+(?:\.[\w-]+)+$/.test(file)) return
  if (file === 'Snip3D.html') return 'dist/' + file
  if (/\.(png|step|json)$/.test(file)) return 'public/' + file
  if (file === 'occt-import-js.wasm' || /^license\.[\w-]+\.txt$/.test(file)) return 'vendor/' + file
  if (/\.(html|css|js|txt)$/.test(file)) return 'web/' + file
}

async function serve(req, res) {
  let handle
  try {
    const file = new URL(req.url, 'http://127.0.0.1').pathname.slice(1) || 'index.html'
    const path = assetPath(file)
    if (!path) return res.writeHead(404).end()
    handle = await open(new URL('../' + path, import.meta.url))
    const info = await handle.stat()
    if (!info.isFile()) return res.writeHead(404).end()
    res.writeHead(200, {
      'Content-Type': mime[extname(file)],
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
    })
    if (req.method === 'HEAD') return res.end()
    await pipeline(handle.createReadStream(), res)
  } catch {
    if (!res.headersSent) res.writeHead(404).end()
    else res.destroy()
  } finally {
    await handle?.close()
  }
}

export async function startServer(preferred = 3000) {
  if (!/^\d+$/.test(String(preferred)) || Number(preferred) > 65535)
    throw Error('PORT 必须是 0 到 65535 之间的整数')
  const first = Number(preferred)
  const server = http.createServer(serve)
  // Bind directly so concurrent launches cannot race between a probe and listen().
  for (let attempt = 0; ; attempt++) {
    const port = attempt < 10 && first + attempt <= 65535 ? first + attempt : 0
    try {
      server.listen(port, '127.0.0.1')
      await once(server, 'listening')
      return { server, url: 'http://127.0.0.1:' + server.address().port + '/' }
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || !port) throw error
    }
  }
}
