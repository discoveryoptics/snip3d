import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { startServer } from '../scripts/server.js'

test('The prebuilt editor, workers and sample resources are served by Node', async (t) => {
  const { server, url } = await startServer(0)
  t.after(() => server.close())
  const page = await fetch(url)
  assert.equal(page.status, 200)
  const html = await page.text()
  for (const name of ['main.js', 'main.css']) {
    const data = await (await fetch(url + name)).arrayBuffer()
    const hash = createHash('sha256').update(new Uint8Array(data)).digest('hex').slice(0, 16)
    const asset = name + '?v=' + hash
    assert(html.includes('"' + asset + '"'))
    assert.equal((await fetch(url + asset)).status, 200)
  }
  for (const [file, type] of Object.entries({
    'main.js': 'text/javascript',
    'main.css': 'text/css',
    'worker.js': 'text/javascript',
    'planner.js': 'text/javascript',
    'lod.js': 'text/javascript',
    'occt-import-js.wasm': 'application/wasm',
    'motor.step': 'model/step',
    'motor.png': 'image/png',
    'motor.json': 'application/json',
  })) {
    const response = await fetch(url + file, { method: 'HEAD' })
    assert.equal(response.status, 200, file)
    assert.equal(response.headers.get('content-type').split(';')[0], type, file)
    assert(Number(response.headers.get('content-length')) > 0, file)
  }
  for (const file of ['package.json', 'server.js', 'samples/model.step']) {
    assert.equal((await fetch(url + file)).status, 404, file)
  }
})

test('Concurrent servers stay on loopback and fall back when the port range fills up', async (t) => {
  const { server, url } = await startServer(0)
  t.after(() => server.close())
  const first = server.address().port
  assert.equal(url, `http://127.0.0.1:${first}/`)
  const urls = new Set([url])
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      const instance = await startServer(String(first))
      t.after(() => instance.server.close())
      assert.equal(instance.server.address().address, '127.0.0.1')
      assert.equal(new URL(instance.url).port, String(instance.server.address().port))
      urls.add(instance.url)
    }),
  )
  assert.equal(urls.size, 11)
  assert(
    [...urls].some((url) => {
      const port = Number(new URL(url).port)
      return port < first || port >= first + 10
    }),
  )
})

test('Invalid port settings fail instead of silently starting a different service', async () => {
  for (const value of ['-1', '65536', '3000x', '1.2', '']) {
    await assert.rejects(startServer(value), /PORT/)
  }
})
