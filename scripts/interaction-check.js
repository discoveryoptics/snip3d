import { chromium } from 'playwright-core'
import { startServer } from './server.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import pkg from '../package.json' with { type: 'json' }

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] })
const server = process.env.SNIP_URL ? null : await startServer(0)
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message.slice(0, 150))
  })
  const $ = (s) => page.locator(s)
  const shot = async (name) => {
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + name + '.png' })
  }
  await page.goto(process.env.SNIP_URL || server.url)
  await $('.guide').click()
  assert.equal(await $('.guide-version').innerText(), 'v' + pkg.version)
  await page.keyboard.press('Escape')
  await $('.preview').click()
  await $('.import-preview canvas').waitFor({ timeout: 30000 })
  const start = await $('.import-stats').innerText()
  await shot('progress')
  await page.waitForFunction(
    (text) => document.querySelector('.import-stats')?.innerText !== text,
    start,
  )
  const canvas = $('.editor canvas')
  await canvas.waitFor()
  await page.getByText('已保存至本地').waitFor()
  const press = (k) => page.keyboard.press(k)
  const axes = $('.view-axes')
  assert.equal(await axes.count(), 1)
  assert.equal(await axes.evaluate((el) => getComputedStyle(el).pointerEvents), 'none')
  const directions = () =>
    axes.evaluate(async (svg) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      return [...svg.querySelectorAll('text')].map((label) => {
        const { e, f } = label.parentNode.transform.baseVal.getItem(0).matrix
        return [Math.round(e), Math.round(f)].map((n) => n || 0)
      })
    })
  const active = () => $('.views button.on').getAttribute('aria-label')
  const b = await canvas.boundingBox(),
    x = b.x + b.width / 2,
    y = b.y + b.height / 2 - 27
  const drag = async (button, mod) => {
    await page.mouse.move(x, y)
    if (mod) await page.keyboard.down(mod)
    await page.mouse.down({ button })
    await page.mouse.move(x + 48, y + 30, { steps: 6 })
    await page.mouse.up({ button })
    if (mod) await page.keyboard.up(mod)
  }
  const hash = () =>
    canvas.evaluate(async (c) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const blob = await new Promise((resolve) => c.toBlob(resolve))
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].join(
        ',',
      )
    })
  const right = [42, 0],
    left = [-42, 0],
    up = [0, -42],
    down = [0, 42],
    center = [0, 0]
  for (const [k, v, expected] of [
    ['1', '前', [right, center, up]],
    ['Control+1', '后', [left, center, up]],
    ['Control+3', '左', [center, left, up]],
    ['3', '右', [center, right, up]],
    ['7', '俯', [right, up, center]],
    ['Control+7', '仰', [right, down, center]],
  ]) {
    await press(k)
    assert.equal(await active(), v + '视图')
    assert.deepEqual(await directions(), expected, v)
  }
  await press('Numpad1')
  assert.equal(await active(), '前视图')
  await press('9')
  assert.equal(await active(), '后视图')
  await press('5')
  assert.equal(await $('.projection').innerText(), '透视')
  assert.deepEqual(await directions(), [[-40, 0], center, [0, -40]])
  assert.match(await axes.getAttribute('aria-label'), /透视/)
  await press('5')
  assert.equal(await $('.projection').innerText(), '正交')
  assert.deepEqual(await directions(), [left, center, up])
  await press('f')
  const origin = await hash()
  const initialAxes = await directions()
  const axisShot = async (name) => {
    if (process.env.OUT) await axes.screenshot({ path: process.env.OUT + '/' + name + '.png' })
  }
  await axisShot('orthographic')
  await $('.projection').click()
  const projected = await directions()
  await axisShot('perspective-axes')
  const length = ([x, y]) => Math.hypot(x, y)
  // In the default isometric view, +X and +Z point toward the eye, +Y away.
  for (const i of [0, 2]) assert(length(projected[i]) > length(initialAxes[i]))
  assert(length(projected[1]) < length(initialAxes[1]))
  await $('.projection').click()
  assert.deepEqual(await directions(), initialAxes)
  assert.match(await axes.getAttribute('aria-label'), /正交/)
  for (const [btn, mod] of [['middle'], ['middle', 'Shift'], ['middle', 'Control'], ['left', 'Alt']]) {
    await drag(btn, mod)
    assert.notEqual(await hash(), origin, btn + ' + ' + (mod || 'drag'))
    if (mod === 'Shift' || mod === 'Control') assert.deepEqual(await directions(), initialAxes)
    else assert.notDeepEqual(await directions(), initialAxes)
    await press('f')
  }
  console.log('Standard views, orbit, pan, zoom OK')
  await page.mouse.click(x, y, { button: 'right' })
  await $('.view-menu').waitFor()
  await press('Escape')
  await $('.view-menu').waitFor({ state: 'hidden' })
  await $('[aria-label="导航设备"]').selectOption('trackpad')
  await page.mouse.move(x, y)
  for (const mod of [null, 'Shift', 'Control']) {
    if (mod) await page.keyboard.down(mod)
    await page.mouse.wheel(4, 8)
    if (mod) await page.keyboard.up(mod)
    await page.waitForFunction(
      (rotated) => !!document.querySelector('.views button.on') !== rotated,
      !mod,
    )
    assert.notEqual(await hash(), origin)
    await press('f')
  }
  const profile = $('[aria-label="操作模式"]')
  assert.equal(await profile.inputValue(), 'blender')
  await profile.selectOption('fusion')
  await drag('middle')
  assert.deepEqual(await directions(), initialAxes)
  assert.notEqual(await hash(), origin)
  await press('F6')
  assert.equal(await hash(), origin)
  await drag('middle', 'Shift')
  assert.notDeepEqual(await directions(), initialAxes)
  await press('f')
  await drag('middle')
  await page.mouse.dblclick(x, y, { button: 'middle' })
  assert.equal(await hash(), origin, 'Fusion double middle click')
  await page.mouse.wheel(4, 8)
  await page.waitForTimeout(120)
  assert.deepEqual(await directions(), initialAxes)
  assert.notEqual(await hash(), origin)
  await profile.selectOption('solidworks')
  await press('Control+3')
  assert.equal(await active(), '左视图')
  await drag('middle', 'Control')
  await press('f')
  assert.equal(await active(), '左视图')
  await press('Control+7')
  assert.equal(await active(), '等轴测图')
  await profile.selectOption('rhino')
  await drag('right')
  assert.deepEqual(await directions(), initialAxes)
  assert.notEqual(await hash(), origin)
  assert.equal(await $('.view-menu').isVisible(), false)
  await press('Control+Shift+e')
  assert.equal(await hash(), origin)
  await press('5')
  const perspective = await directions()
  await drag('right')
  assert.notDeepEqual(await directions(), perspective)
  assert.equal(await $('.view-menu').isVisible(), false)
  await page.mouse.click(x, y, { button: 'right' })
  await $('.view-menu').waitFor()
  await press('Escape')
  await press('f')
  await $('[aria-label="使用指南"]').click()
  assert.match(await $('dialog[open]').innerText(), /视口与选择 · Rhino/)
  await page.keyboard.press('Escape')
  console.log('Guide, Fusion pan and fit, SOLIDWORKS views and Rhino right-click vs drag OK')
  await $('[data-node="p0"] .name').click()
  const range = $('#transparency')
  await range.waitFor()
  const track = await range.boundingBox()
  await page.mouse.move(track.x + 10, track.y + track.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * 0.65, track.y + track.height / 2, { steps: 10 })
  await page.mouse.up()
  const value = +(await range.inputValue())
  assert(value > 55 && value < 75)
  assert.equal(await $('.history button').count(), 2)
  await shot('editor')
  await press('Control+z')
  await $('[data-node="p0"] .name').click()
  assert.equal(await range.inputValue(), '0')
  await press('Control+Shift+z')
  await $('[data-node="p0"] .name').click()
  assert.equal(+(await range.inputValue()), value)
  const metal = $('#metalness')
  const rough = $('#roughness')
  assert.equal(await metal.inputValue(), '76')
  assert.equal(await rough.inputValue(), '25')
  const box = await metal.boundingBox()
  const before = await hash()
  await page.mouse.move(box.x + box.width * 0.76, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.22, box.y + box.height / 2, { steps: 10 })
  assert.notEqual(await hash(), before)
  assert.equal(await $('.history button').count(), 2)
  await page.mouse.up()
  const metallic = Number(await metal.inputValue())
  assert(metallic > 10 && metallic < 30)
  assert.equal(await $('.history button').count(), 3)
  await rough.press('End')
  assert.equal(await rough.inputValue(), '100')
  await press('Control+z')
  await $('[data-node="p0"] .name').click()
  assert.equal(await rough.inputValue(), '25')
  await press('Control+Shift+z')
  await $('[data-node="p0"] .name').click()
  assert.equal(await rough.inputValue(), '100')
  await shot('surface')
  await page.getByText('已保存至本地').waitFor()
  await page.reload()
  await $('.cards .open-model').first().click()
  await $('[data-node="p0"] .name').click()
  assert.equal(await $('[aria-label="导航设备"]').inputValue(), 'trackpad')
  assert.equal(await profile.inputValue(), 'rhino')
  assert.equal(+(await range.inputValue()), value)
  assert.equal(Number(await metal.inputValue()), metallic)
  assert.equal(await rough.inputValue(), '100')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 GLB', exact: true }).click()
  const data = readFileSync(await (await download).path())
  const doc = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
  assert(
    doc.materials.some(
      (m) =>
        m.alphaMode === 'BLEND' &&
        m.pbrMetallicRoughness.metallicFactor === metallic / 100 &&
        (m.pbrMetallicRoughness.roughnessFactor ?? 1) === 1 &&
        Math.abs(m.pbrMetallicRoughness.baseColorFactor[3] - (100 - value) / 100) < 1e-5,
    ),
  )
  console.log('Surface preview, undo, redo, restore & GLB OK')
  await press('h')
  await page
    .getByText(/1 个隐藏/)
    .first()
    .waitFor()
  await press('Alt+h')
  await press('a')
  assert.equal(await $('.node.active').count(), 38)
  for (const slider of [range, metal, rough])
    assert.equal(await slider.getAttribute('aria-valuetext'), '多种值')
  await metal.press('Home')
  await rough.press('Home')
  assert.equal(await metal.getAttribute('aria-valuetext'), '0%')
  assert.equal(await rough.getAttribute('aria-valuetext'), '0%')
  await range.focus()
  await press('End')
  assert.equal(await range.getAttribute('aria-valuetext'), '100%')
  await press('Home')
  assert.equal(await range.getAttribute('aria-valuetext'), '0%')
  await $('.inspect fieldset select').selectOption('半透明玻璃')
  assert.equal(await metal.inputValue(), '0')
  assert.equal(await rough.inputValue(), '6.5')
  assert.equal(await range.inputValue(), '64')
  await range.focus()
  await press('Alt+a')
  assert.equal(await $('.node.active').count(), 0)
  await press('b')
  await drag('left')
  await shot('box')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('mobile')
  assert.deepEqual(errors, [])
  console.log('Selection and visibility OK')
} finally {
  await browser.close()
  server?.server.close()
}
