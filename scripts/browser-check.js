import { chromium } from 'playwright-core'
import { startServer } from './server.js'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer'

const input = resolve(process.argv[2] || 'public/planet.step')
const hd = input.endsWith('HD-GEN-III-5-30X56SFIR.stp')
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--disable-background-networking'],
})
let local
try {
  if (!process.env.SNIP_URL) local = await startServer(0)
  const page = await browser.newPage({ viewport: { width: 1500, height: 920 } })
  if (process.env.FALLBACK)
    await page.addInitScript(() =>
      Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined }),
    )
  if (hd)
    await page.addInitScript(() => {
      // Count submitted triangles without touching the geometry or loader.
      window.draws = []
      const proto = WebGL2RenderingContext.prototype,
        get = proto.getExtension
      proto.getExtension = function (name) {
        const ext = get.call(this, name)
        if (name === 'WEBGL_multi_draw' && ext && !ext.observed) {
          ext.observed = true
          const draw = ext.multiDrawElementsWEBGL
          ext.multiDrawElementsWEBGL = function (...args) {
            const [, counts, offset, , , , len] = args
            window.draws.push(counts.subarray(offset, offset + len).reduce((a, b) => a + b, 0) / 3)
            return draw.apply(this, args)
          }
        }
        return ext
      }
    })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message.slice(0, 200))
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 300))
  })
  await page.goto(process.env.SNIP_URL || local.url)
  if (process.env.CANCEL) {
    await page.locator('input[type=file]').setInputFiles(input)
    await page.waitForSelector('.import-preview canvas', { timeout: 30000 })
    await page.getByRole('button', { name: '取消' }).click()
    await page.waitForFunction(() => !document.querySelector('.shade'))
    for (let i = 0; i < 40 && page.workers().length; i++) {
      if (i % 4 === 0)
        console.log(
          'workers',
          i / 4,
          page.workers().map((w) => w.url().slice(-16)),
        )
      await page.waitForTimeout(250)
    }
    assert.equal(page.workers().length, 0)
    await page.reload()
    assert.equal(await page.locator('.cards .open-model').count(), 0)
    console.log('cancel OK')
  }
  const start = Date.now()
  const log = (...args) => console.log((Date.now() - start) / 1000, ...args)
  const ready = async () => {
    await page.waitForSelector('.editor canvas,[role=alert]', { timeout: 150000 })
    const alert = await page
      .locator('[role=alert]')
      .textContent({ timeout: 50 })
      .catch(() => null)
    if (alert) throw Error(alert)
    log(await page.locator('.budget').innerText())
  }
  await page.locator('input[type=file]').setInputFiles(input)
  if (hd || process.env.OUT) {
    await page.waitForSelector('.import-preview canvas,.editor canvas,[role=alert]', { timeout: 120000 })
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    )
    log('preview', await page.locator('.import-stats').allInnerTexts())
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/preview.png' })
  }
  await ready()
  await page
    .getByText(/已保存至本地|本地保存失败/)
    .first()
    .waitFor()
  const stats = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('snip3d')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    const request = (r) => new Promise((resolve) => (r.onsuccess = () => resolve(r.result)))
    const [m] = await request(db.transaction('models').objectStore('models').getAll())
    if (!m) throw Error('Cache failed')
    const faces = m.meshes.reduce((sum, m) => sum + m.faces.length, 0)
    let file
    if (m.file) {
      const root = await navigator.storage.getDirectory()
      const directory = await root.getDirectoryHandle('snip3d')
      file = await (await directory.getFileHandle(m.file)).getFile()
    }
    db.close()
    return {
      parts: m.meshes.length,
      faces,
      triangles: m.meshes.reduce((sum, m) => sum + m.t[1] / 3, 0),
      file: file?.size,
      chunks: m.chunks,
      colors: m.meshes.filter((m) => m.color).length,
    }
  })
  log('saved', stats)
  if (hd) {
    assert.equal(stats.parts, 105)
    assert.equal(stats.faces, 24232)
    assert.equal(stats.colors, 51)
  }
  if (process.env.FALLBACK) assert(stats.chunks)
  if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/editor.png' })
  await page.reload()
  const card = page.locator('.cards .open-model').first()
  await card.waitFor()
  const restore = Date.now()
  await card.click()
  await ready()
  log('restore ms', Date.now() - restore)
  const budget = await page.locator('.budget span').innerText()
  assert(budget.includes(stats.triangles.toLocaleString('en-US')))
  if (hd) {
    const canvas = page.locator('.editor canvas')
    const box = await canvas.boundingBox()
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2 - 27
    await page.mouse.move(x, y)
    if (await page.evaluate(() => window.draws.length)) {
      for (let attempt = 0; attempt < 45; attempt++) {
        await page.mouse.wheel(0, -100)
        await page.waitForTimeout(100)
        if (
          await page.evaluate((total) => window.draws.some((n) => n > 0 && n < total), stats.triangles)
        )
          break
      }
      await page.waitForTimeout(350)
      const draws = await page.evaluate(() => window.draws)
      log('orbit', draws.slice(-6))
      assert(draws.some((n) => n > 0 && n < stats.triangles))
      assert.equal(draws.at(-1), stats.triangles)
      await page.mouse.down({ button: 'middle' })
      await page.mouse.move(x + 20, y + 12, { steps: 4 })
      await page.mouse.up({ button: 'middle' })
      await page.waitForTimeout(350)
      const rotated = await page.evaluate((start) => window.draws.slice(start), draws.length)
      assert(rotated.some((n) => n > 0 && n < stats.triangles))
      assert.equal(rotated.at(-1), stats.triangles)
      log('rotate', rotated.slice(-5))
    }
    await page.mouse.click(x, y)
    await page.locator('.node.active').first().waitFor({ timeout: 4000 })
    log('picked', await page.locator('.node.active').first().innerText())
    await page.getByRole('button', { name: '去零', exact: true }).click()
    await page
      .locator('.inspect')
      .getByText(/预计剔除 3 个零件/)
      .waitFor({ timeout: 3000 })
    await page.locator('.inspect').getByRole('button', { name: '确认清理' }).click()
    await page
      .getByText(/102 个零件/)
      .first()
      .waitFor({ timeout: 3000 })
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await page
      .getByText(/105 个零件/)
      .first()
      .waitFor({ timeout: 3000 })
    await page.getByText('已保存至本地').waitFor()
    log('trim & undo OK')
  }
  const download = page.waitForEvent('download', { timeout: 60000 })
  await page.getByRole('button', { name: '导出 GLB', exact: true }).click()
  const file = await download
  if (process.env.OUT) await file.saveAs(process.env.OUT + '/export.glb')
  const glb = readFileSync(await file.path())
  const { scene } = await new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '')
  let meshes = 0,
    triangles = 0
  scene.traverse((o) => {
    if (!o.isMesh) return
    meshes++
    const g = o.geometry
    for (const i of g.index.array) assert(i < g.attributes.position.count)
    for (const v of g.attributes.position.array) assert(Number.isFinite(v))
    triangles += g.index.count / 3
  })
  log('GLB', glb.length, meshes, triangles)
  assert.equal(meshes, stats.parts)
  assert.equal(triangles, stats.triangles)
  assert.deepEqual(errors, [])
} finally {
  local?.server.close()
  await browser.close()
}
