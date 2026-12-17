import { chromium } from 'playwright-core'
import { startServer } from './server.js'
import { formatSize } from '../src/usage.js'
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] })
const server = process.env.SNIP_URL ? null : await startServer(0)
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 500))
  })
  if (process.env.FALLBACK)
    await page.addInitScript(() =>
      Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined }),
    )
  const $ = (selector) => page.locator(selector)
  const shot = async (name) => {
    if (process.env.OUT)
      await page.screenshot({ path: process.env.OUT + '/' + name + '.png', fullPage: true })
  }
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const home = () => click('返回启动台')
  const ready = () => page.getByText('已保存至本地').waitFor()
  await page.goto(process.env.SNIP_URL || server.url)
  await $('.preview').click()
  await ready()
  assert.equal(
    await $('.viewport').evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(0, 0, 0)',
  )
  await click('背景')
  await shot('picker')
  await click('虚空')
  await $('.viewport.bg-void').waitFor()
  await shot('void')
  const canvas = $('.editor canvas')
  const digest = () =>
    canvas.evaluate(async (c) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const blob = await new Promise((r) => c.toBlob(r))
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].join(
        ',',
      )
    })
  const original = await digest()
  const corners = () =>
    canvas.evaluate(async (c) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const copy = document.createElement('canvas')
      copy.width = c.width
      copy.height = c.height
      const ctx = copy.getContext('2d')
      ctx.drawImage(c, 0, 0)
      const alpha = []
      for (const x of [2, c.width - 3])
        for (const y of [2, c.height - 3]) alpha.push(ctx.getImageData(x, y, 1, 1).data[3])
      return alpha
    })
  await click('剖切箱')
  const limits = () => $('.clipping input').evaluateAll((inputs) => inputs.map((el) => +el.value))
  const full = [0, 100, 0, 100, 0, 100]
  assert.deepEqual(await limits(), full)
  assert.equal(await digest(), original)
  for (const name of ['X下限', 'X下限', 'Y下限', 'Z下限', 'X上限', 'Y上限', 'Z上限', 'X下限']) {
    const slider = page.getByRole('slider', { name })
    const { x, y, width, height } = await slider.boundingBox()
    await page.mouse.move(x + width * 0.5, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x + width * (name.includes('下') ? 0.33 : 0.67), y + height / 2, { steps: 4 })
    const alpha = await corners()
    assert((await $('.clipping small').innerText()).startsWith(name))
    assert(
      alpha.every((a) => Math.abs(a - 255 * 0.3) <= 1),
      name + ' opacity ' + alpha,
    )
    await page.mouse.up()
    assert.deepEqual(await corners(), [0, 0, 0, 0])
  }
  await click('关闭剖切')
  console.log('Repeated drags, cross-axis focus transfer and 30% glass at all corners OK')
  for (const key of ['1', '5']) {
    if (key === '5') await page.keyboard.press('f')
    await page.keyboard.press(key)
    await click('剖切箱')
    const slider = page.getByRole('slider', { name: 'X下限' })
    await slider.focus()
    await page.keyboard.down('PageUp')
    const active = await digest()
    await shot(key === '1' ? 'edge-on' : 'perspective')
    if (key === '5') assert((await corners()).every((a) => Math.abs(a - 76.5) <= 1))
    await page.keyboard.up('PageUp')
    assert.notEqual(await digest(), active)
    await click('关闭剖切')
  }
  await page.keyboard.press('f')
  assert.equal(await digest(), original)
  for (const axis of ['X', 'Y', 'Z'])
    for (const side of ['下限', '上限']) {
      await click('剖切箱')
      const slider = page.getByRole('slider', { name: axis + side })
      const rect = await slider.boundingBox()
      const y = rect.y + rect.height / 2
      await page.mouse.move(rect.x + rect.width * 0.48, y)
      await page.mouse.down()
      await page.mouse.move(rect.x + rect.width * (side === '下限' ? 0.34 : 0.65), y, { steps: 4 })
      await $('.clipping small').waitFor()
      const value = await slider.inputValue()
      const active = await digest()
      if (side === '下限') await shot(axis)
      await page.mouse.up()
      await $('.clipping small').waitFor({ state: 'detached' })
      assert.equal(await slider.inputValue(), value)
      const released = await digest()
      assert.notEqual(active, released, axis + side + ' guide did not disappear')
      assert.notEqual(original, released, axis + side + ' clip has no effect')
      await slider.focus()
      await page.keyboard.down('ArrowLeft')
      await $('.clipping small').waitFor()
      await page.keyboard.up('ArrowLeft')
      await $('.clipping small').waitFor({ state: 'detached' })
      await click('关闭剖切')
      assert.equal(await digest(), original)
    }
  console.log('All six clipping handles, keyboard, release and full geometry OK', errors)
  await click('剖切箱')
  const saved = await limits()
  assert(saved.every((value, i) => value !== full[i]))
  assert.equal(await $('.history button').count(), 1)
  await click('关闭剖切')
  await click('背景')
  await $('.background-picker input').setInputFiles('public/bearing.png')
  await $('.viewport.bg-custom').waitFor()
  await shot('custom')
  assert.equal(await digest(), original)
  await home()
  for (let i = 2; i <= 7; i++) {
    await $('.launch input[type=file]').setInputFiles(
      i % 2 ? 'public/bearing.step' : 'public/motor.step',
    )
    await ready()
    if (i === 2) {
      await click('剖切箱')
      assert.deepEqual(await limits(), full)
      await page.getByRole('slider', { name: 'Z上限' }).press('ArrowLeft')
      assert.deepEqual(await limits(), [0, 100, 0, 100, 0, 99])
    }
    await home()
    await $('.cards .open-model')
      .nth(i - 1)
      .waitFor()
  }
  await page.reload()
  await $('.cards .open-model').nth(6).waitFor()
  await $('.cards .open-model').nth(5).click()
  await ready()
  assert.deepEqual(await limits(), [0, 100, 0, 100, 0, 99])
  await home()
  await $('.cards .open-model').nth(6).waitFor()
  const cards = await page.evaluate(async () => {
    const get = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    const db = await get(indexedDB.open('snip3d'))
    const cards = await get(db.transaction('recents').objectStore('recents').getAll())
    db.close()
    return cards.sort((a, b) => b.time - a.time)
  })
  assert.equal(cards.length, 7)
  assert(cards.every((c) => c.bytes > 0))
  assert.deepEqual(
    await $('.cache-size').allTextContents(),
    cards.map((c) => formatSize(c.bytes)),
  )
  const total = cards.reduce((sum, c) => sum + c.bytes, statSync('public/bearing.png').size)
  assert.equal(await $('.cache-total b').innerText(), formatSize(total))
  await shot('cards')
  const erase = $('.delete-cache').nth(1)
  const target = cards[1]
  const cacheState = (checkFiles = false) =>
    page.evaluate(
      async ({ id, checkFiles }) => {
        const read = (request) =>
          new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
          })
        const db = await read(indexedDB.open('snip3d'))
        const stores = ['recents', 'histories', 'models', 'chunks']
        const tx = db.transaction(stores)
        const [card, history, model, chunks] = await Promise.all([
          read(tx.objectStore('recents').count(id)),
          read(tx.objectStore('histories').count(id)),
          read(tx.objectStore('models').get(id)),
          read(tx.objectStore('chunks').count(IDBKeyRange.bound([id, 0], [id, Infinity]))),
        ])
        db.close()
        const files = []
        // A file:// page can expose getDirectory but deny access at runtime.
        if (model?.file || checkFiles) {
          const root = await navigator.storage.getDirectory()
          const folder = await root.getDirectoryHandle('snip3d')
          for await (const file of folder.keys()) files.push(file)
        }
        return { card, history, model: !!model, file: model?.file, chunks, files: files.sort() }
      },
      { id: target.id, checkFiles },
    )
  const before = await cacheState()
  if (process.env.FALLBACK || !before.file) assert(before.chunks > 0)
  else assert(before.files.includes(before.file))
  await erase.click()
  const dialog = $('.delete-dialog')
  await dialog.waitFor()
  assert((await dialog.innerText()).includes(target.name))
  assert((await dialog.innerText()).includes(formatSize(target.bytes)))
  assert.equal(await page.locator(':focus').innerText(), '取消')
  await shot('delete')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await erase.click()
  await click('取消')
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(await cacheState(), before)
  await erase.click()
  await click('确认删除')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await $('.cards .open-model').count(), 6)
  assert.equal(await $('.cache-total b').innerText(), formatSize(total - target.bytes))
  const after = await cacheState(!!before.file)
  assert.equal(after.card + after.history + after.chunks, 0)
  assert(!after.model)
  assert.deepEqual(
    after.files,
    before.files.filter((name) => name !== before.file),
  )
  await page.reload()
  await $('.open-model').nth(5).waitFor()
  assert.equal(await $('.open-model').count(), 6)
  console.log(
    before.file ? 'OPFS' : 'IndexedDB chunks',
    'cancel, removal, remaining files, totals and reload OK',
  )
  await $('.cards .open-model').last().click()
  await ready()
  await $('.viewport.bg-custom').waitFor()
  assert.equal(await digest(), original)
  assert.equal(await $('.clipping').count(), 0)
  await click('剖切箱')
  assert.deepEqual(await limits(), saved)
  await click('关闭剖切')
  console.log('Independent section settings restored for open and closed boxes')
  await click('背景')
  await click('移除')
  await $('.viewport.bg-black').waitFor()
  await home()
  await page.waitForFunction(() => !document.querySelector('.cache-total').innerText.includes('背景'))
  assert.equal(await $('.cards .open-model').count(), 6)
  console.log('Saved background, 7 models, card + total sizes, oldest model restore OK')
  for (let count = 6; count > 0; count--) {
    await $('.delete-cache').first().click()
    await click('确认删除')
    await dialog.waitFor({ state: 'detached' })
  }
  await $('.empty').waitFor()
  assert.equal(await $('.cache-total b').innerText(), formatSize(0))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server?.server.close()
}
