import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { startServer } from './server.js'
import { fmt, qualityNames } from '../src/model.js'

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] })
const server = process.env.SNIP_URL ? null : await startServer(0)
try {
  const page = await browser.newPage({ viewport: { width: 1320, height: 850 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  if (process.env.FALLBACK)
    await page.addInitScript(() =>
      Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined }),
    )
  const $ = (selector) => page.locator(selector)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const ready = () => page.getByText('已保存至本地').waitFor()
  const triangles = async () => Number((await $('.budget span').innerText()).replace(/\D/g, ''))
  const shot = async (name) => {
    if (process.env.OUT) await page.screenshot({ path: process.env.OUT + '/' + name + '.png' })
  }
  await page.goto(process.env.SNIP_URL || server.url)
  assert.equal(await $('.import-quality [aria-pressed=true]').innerText(), '标准')
  await shot('quality')
  await page.setViewportSize({ width: 360, height: 800 })
  await shot('quality-mobile')
  assert(await $('.import-quality').evaluate((el) => el.getBoundingClientRect().right <= innerWidth))
  await page.setViewportSize({ width: 1320, height: 850 })

  // Run the same STEP through four different launch paths.
  const counts = []
  for (const [index, name] of qualityNames.entries()) {
    await click(name)
    const offline = page.url().startsWith('file:')
    if (index === 0) await $('.preview').click()
    else if (index === 1 || offline) await $('.launch input[type=file]').setInputFiles('public/planet.step')
    else if (index === 2) {
      await $('[aria-label="STEP 文件链接"]').fill(new URL('planet.step', page.url()).href)
      await click('导入')
    } else {
      const dataTransfer = await page.evaluateHandle(async () => {
        const transfer = new DataTransfer()
        const blob = await (await fetch('planet.step')).blob()
        transfer.items.add(new File([blob], 'planet.step'))
        return transfer
      })
      await $('.drop').dispatchEvent('drop', { dataTransfer })
      await dataTransfer.dispose()
    }
    await ready()
    counts.push(await triangles())
    await click('返回启动台')
    await $('.open-model').nth(index).waitFor()
    assert((await $('.open-model').first().innerText()).includes(name))
  }
  console.log('Triangles by import quality', counts)
  assert(counts.every((n, i) => !i || n > counts[i - 1]))
  await page.reload()
  await $('.open-model').nth(3).click()
  await ready()
  assert.equal(await triangles(), counts[0])
  await click('面级')
  const canvas = await $('.editor canvas').boundingBox()
  await page.mouse.move(canvas.x + canvas.width * 0.18, canvas.y + canvas.height * 0.22)
  await page.mouse.down()
  await page.mouse.move(canvas.x + canvas.width * 0.82, canvas.y + canvas.height * 0.78, { steps: 5 })
  await page.mouse.up()
  await $('[aria-label="网格精度"]').selectOption('1')
  await $('.history button').nth(1).waitFor({ state: 'attached' })
  await ready()
  const edited = await triangles()
  assert(edited > counts[0])
  await page.reload()
  await $('.open-model').first().click()
  await ready()
  assert.equal(await triangles(), edited)
  await click('撤销')
  await $('.budget span').filter({ hasText: fmt(counts[0]) }).waitFor({ timeout: 4000 })
  assert.equal(await triangles(), counts[0])
  assert.deepEqual(errors, [])
  console.log('Coarse import, standard face edits, cache and undo OK')
} finally {
  await browser.close()
  server?.server.close()
}
