import { chromium } from 'playwright-core'
import { startServer } from './server.js'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] })
const server = process.env.SNIP_URL ? null : await startServer(0)
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true })
  page.setDefaultTimeout(15000)
  const $ = (s) => page.locator(s)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 300))
  })
  const shot = async (name) => {
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + name + '.png' })
  }
  const read = () =>
    $('.editor canvas').evaluate(async (c) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const blob = await new Promise((r) => c.toBlob(r))
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].join(
        ',',
      )
    })
  const saved = () => page.getByText('已保存至本地').waitFor()
  await page.goto(process.env.SNIP_URL || server.url)
  const logo = $('.brand img')
  await logo.evaluate((img) => img.decode())
  assert.equal(await logo.evaluate((img) => img.naturalWidth), 36)
  await $('.preview').click()
  await saved()
  const toggle = (name) => page.getByRole('button', { name, exact: true }).click()
  const panels = async (left, right) => {
    for (const [id, open] of [
      ['assembly-panel', left],
      ['properties-panel', right],
    ]) {
      await $('#' + id).waitFor({ state: open ? 'visible' : 'hidden' })
      assert.equal(await $('[aria-controls="' + id + '"]').getAttribute('aria-expanded'), String(open))
    }
  }
  const historyPanel = $('.history-panel')
  assert.equal(await historyPanel.getAttribute('open'), null)
  assert(
    (await historyPanel.boundingBox()).y >=
      (await $('.budget').boundingBox()).y + (await $('.budget').boundingBox()).height,
  )
  await panels(true, true)
  await toggle('装配结构')
  await panels(false, true)
  await toggle('属性与导出')
  await panels(false, false)
  await $('summary').click()
  await $('.history-panel[open]').waitFor()
  await toggle('装配结构')
  await panels(true, false)
  await toggle('沉浸显示')
  await $('.editor.immersive').waitFor()
  const immersive = async () => {
    for (const name of [
      'header',
      'footer',
      'aside.left',
      'aside.right',
      '.toptools',
      '.view-info',
      '.dock',
      '.view-axes',
      '.clipping',
      '.view-menu',
    ])
      assert(!(await $('.editor ' + name).isVisible()), name)
    const c = $('.editor canvas')
    assert.deepEqual(await c.boundingBox(), { x: 0, y: 0, ...page.viewportSize() })
  }
  await read()
  await immersive()
  await shot('immersive')
  const beforeDrag = await read()
  await page.mouse.move(700, 400)
  await page.mouse.down()
  await page.mouse.move(760, 450, { steps: 5 })
  await page.mouse.up()
  assert.notEqual(await read(), beforeDrag)
  await page.mouse.click(700, 400, { button: 'right' })
  await immersive()
  await page.keyboard.press('Escape')
  await panels(true, false)
  await $('.history-panel[open]').waitFor()
  await $('summary').click()
  await toggle('属性与导出')
  await page.keyboard.press('f')
  await panels(true, true)
  await toggle('剖切箱')
  await $('[data-node=p0] .name').click()
  await page.mouse.move(700, 400)
  const clipped = await read()
  await toggle('沉浸显示')
  await read()
  await immersive()
  await page.keyboard.press('h')
  await page.keyboard.press('Escape')
  await $('.clipping').waitFor()
  await $('#transparency').waitFor()
  assert.equal(await read(), clipped)
  await toggle('关闭剖切')
  await page.keyboard.press('Escape')
  console.log('Independent side panels, detached history and immersive navigation OK')
  const lighting = $('.lighting select')
  const mode = async (kind) => {
    await lighting.selectOption(kind)
    assert.equal(await lighting.inputValue(), kind)
    return read()
  }
  const start = await read()
  const blender = await mode('blender')
  await shot('blender')
  const fusion = await mode('fusion')
  await shot('fusion')
  const moonlight = await mode('moonlight')
  await shot('moonlight')
  assert.equal(new Set([start, blender, fusion, moonlight]).size, 4)
  assert.equal(await mode('snip3d'), start)
  assert.equal(await mode('blender'), blender)
  await $('.projection').click()
  await page.keyboard.press('8')
  assert.notEqual(await read(), blender)
  await page.keyboard.press('f')
  assert.equal(await read(), blender)
  assert.equal(await mode('fusion'), fusion)
  assert.equal(await mode('moonlight'), moonlight)
  const display = async (label) => {
    await page.getByRole('button', { name: label, exact: true }).click()
    return read()
  }
  const mesh = await display('网格')
  await shot('mesh')
  const alpha = await $('.editor canvas').evaluate((canvas) => {
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    const ctx = copy.getContext('2d')
    ctx.drawImage(canvas, 0, 0)
    const pixels = ctx.getImageData(0, 0, copy.width, copy.height).data
    const counts = { surface: 0, interior: 0, front: 0, opaque: 0 }
    for (let i = 3; i < pixels.length; i += 4) {
      const a = pixels[i]
      if (a > 220) counts.opaque++
      else if (a > 150) counts.front++
      else if (a > 55) counts.interior++
      else if (a > 20) counts.surface++
    }
    return counts
  })
  assert.equal(alpha.opaque, 0)
  assert(alpha.surface > 1000 && alpha.interior > 1000 && alpha.front > 1000, JSON.stringify(alpha))
  assert(await lighting.isDisabled())
  assert.notEqual(mesh, moonlight)
  assert.equal(await display('材质'), moonlight)
  await mode('fusion')
  assert.equal(await display('网格'), mesh)
  await display('材质')
  assert.equal(await mode('moonlight'), moonlight)
  assert.equal(await $('.history button').count(), 1)
  console.log('Lighting, projection, reset and unchanged history OK')
  await $('[data-node=p0] .name').click()
  await page.mouse.move(700, 400)
  const selected = await read()
  const selectedMesh = await display('网格')
  assert.equal(await $('#transparency').count(), 0)
  assert.equal(await $('.inspect fieldset select').count(), 0)
  assert.equal(await display('材质'), selected)
  const props = () =>
    page.evaluate(() =>
      ['.inspect .bar', '.inspect fieldset', '#transparency', '.export'].map((s) => {
        const b = document.querySelector(s).getBoundingClientRect()
        return [b.x, b.y, b.width, b.height]
      }),
    )
  const initial = await props()
  await $('#transparency').focus()
  for (let i = 0; i < 32; i++) await page.keyboard.press('ArrowRight')
  await saved()
  const changed = await read()
  assert.equal(await display('网格'), selectedMesh)
  assert.equal(await display('材质'), changed)
  assert.equal(await $('#transparency').inputValue(), '32')
  console.log('Neutral mesh ignores lighting and opacity, then restores material appearance OK')
  assert.equal(await $('.history button').count(), 33)
  assert.deepEqual(await props(), initial)
  await $('.history-panel:not([open])').waitFor()
  await $('summary').click()
  await $('.history-panel[open]').waitFor()
  const waitForCurrentStep = () =>
    page.waitForFunction(() => {
      const active = document.querySelector('.history .on').getBoundingClientRect()
      return (
        active.y >= document.querySelector('summary').getBoundingClientRect().bottom - 1 &&
        active.bottom <= document.querySelector('.history-panel').getBoundingClientRect().bottom + 1
      )
    })
  await waitForCurrentStep()
  await shot('long')
  await $('.history-panel').evaluate((p) => (p.scrollTop = 0))
  assert.deepEqual(await props(), initial)
  await $('summary').click()
  await $('.history-panel:not([open])').waitFor()
  await shot('collapsed')
  assert.deepEqual(await props(), initial)
  await $('#transparency').press('ArrowRight')
  await saved()
  await $('.history-panel:not([open])').waitFor()
  await $('summary').press('Enter')
  await $('.history-panel[open]').waitFor()
  await waitForCurrentStep()
  await $('.history button').nth(2).click()
  assert.equal(await $('.history .on span').textContent(), '3')
  await page.keyboard.press('Control+z')
  assert.equal(await $('.history .on span').textContent(), '2')
  await page.keyboard.press('Control+Shift+z')
  assert.equal(await $('.history .on span').textContent(), '3')
  await saved()
  console.log('34 history entries, independent scrolling, fold, undo and redo OK')
  await page.reload()
  await $('.cards .open-model').first().click()
  await saved()
  assert.equal(await lighting.inputValue(), 'moonlight')
  await $('.history-panel:not([open])').waitFor()
  await $('[data-node=p0] .name').click()
  for (const [width, height] of [
    [1140, 620],
    [951, 560],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    if (width === 390) {
      await panels(false, false)
      await toggle('装配结构')
      await panels(true, false)
      await toggle('属性与导出')
      await panels(false, true)
      await toggle('沉浸显示')
      await read()
      await immersive()
      await page.touchscreen.tap(150, 400)
      await page.touchscreen.tap(150, 400)
      await $('.editor:not(.immersive)').waitFor()
      await panels(false, true)
    }
    await $('.inspect fieldset').waitFor()
    const top = (await $('.inspect fieldset').boundingBox()).y
    if (width === 390) await toggle('属性与导出')
    await $('summary').click()
    await $('.history-panel[open]').waitFor()
    await waitForCurrentStep()
    await shot('history-' + width)
    if (width !== 390) assert.equal((await $('.inspect fieldset').boundingBox()).y, top)
    assert(
      await $('.history-panel').evaluate((p) => p.clientHeight >= 90 && p.scrollHeight > p.clientHeight),
    )
    await $('summary').click()
    await $('.history-panel:not([open])').waitFor()
    if (width === 390) await toggle('属性与导出')
    assert(await $('.export').evaluate((p) => p.getBoundingClientRect().bottom <= innerHeight))
  }
  console.log('Saved presets and history state, short and mobile panels OK')
  await page.setViewportSize({ width: 1440, height: 900 })
  await mode('snip3d')
  const surfaces = new Set()
  for (const name of ['磨砂塑料', '橡胶', '半透明玻璃', '拉丝金属']) {
    await $('.inspect fieldset select').selectOption(name)
    // Compare the same selected part with color, opacity and lighting held fixed.
    await $('#transparency').press('Home')
    assert.equal(await $('#transparency').inputValue(), '0')
    const surface = await read()
    surfaces.add(surface)
    assert.equal(await display('网格'), selectedMesh)
    assert.equal(await display('材质'), surface)
  }
  assert.equal(surfaces.size, 4)
  assert.deepEqual(errors, [])
  console.log('Four distinct selected material appearances at equal opacity, identical grid OK')
} finally {
  await browser.close()
  server?.server.close()
}
