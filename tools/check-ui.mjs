import { chromium } from 'playwright-core'
import { start } from './demo.mjs'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const standalone = process.env.SKYDIVE_TEST_URL || pathToFileURL(resolve('out/open-skydive.html')).href
const server = start(0)
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH })
const failures = []
try {
  for (const path of ['/.env', '/desktop/config.mjs', '/.git/config', '/package.json', '/%2e%2e/.env']) {
    assert.equal((await fetch(origin + path)).status, 404)
  }
  for (const [url, lang, width, height] of [
    [origin + '/ui/index.html', 'zh-CN', 1100, 800],
    [standalone, 'en', 1120, 820],
    [standalone, 'zh', 390, 844],
    [standalone, 'en', 390, 844],
  ]) {
    if (url.startsWith('file:') && !existsSync('out/open-skydive.html'))
      throw Error('Run npm run build:demo first')
    const page = await browser.newPage({ viewport: { width, height }, locale: lang })
    page.on('console', (m) => {
      if (m.type() === 'error') failures.push(m.text().slice(0, 150))
    })
    page.on('pageerror', (e) => failures.push(e.message))
    const $ = (selector) => page.locator(selector)
    const wait = async (phase) =>
      page.waitForFunction((p) => document.querySelector('#feedback').dataset.phase === p, phase, {
        timeout: 4000,
      })
    await page.goto(url + '?lang=' + lang)
    await page.waitForSelector('body[data-ready=yes]', { timeout: 5000 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    if (process.env.SKYDIVE_SCREENSHOTS)
      await page.screenshot({ path: process.env.SKYDIVE_SCREENSHOTS + '/ui-' + lang + width + '.png' })
    await $('#prompt').fill('draft')
    await $('#runDemo').click()
    await wait('done')
    assert.equal(await $('#title').inputValue(), 'Golden Hour')
    assert.equal(await $('#ink ellipse').count(), 1)
    assert.equal(await $('#prompt').inputValue(), 'draft')
    await $('#prompt').fill('')
    await $('#dismiss').click()
    await $('#reset').click()
    assert.equal(await $('#ink ellipse').count(), 0)
    await $('#ideas button').first().click()
    await wait('done')
    assert.equal(await $('.poster').getAttribute('data-theme'), 'dusk')
    await $('#runSummary').click()
    assert.equal(await $('#workflow').isVisible(), true)
    assert.equal(
      await $('#runSummary')
        .innerText()
        .then((t) => t.includes('tokens')),
      false,
    )
    await $('#dismiss').click()
    await $('#ideas button').nth(1).click()
    await wait('done')
    assert.equal(await $('#title').inputValue(), 'Cloud Nine')
    await $('#dismiss').click()
    await $('#ideas button').last().click()
    await $('#ink ellipse').waitFor({ timeout: 2000 })
    await $('#clear').click()
    assert.equal(await $('#ink ellipse').count(), 0)
    await $('#prompt').fill('wait 1200; use forest')
    await $('#prompt').press('Enter')
    await wait('running')
    await page.mouse.move(width * 0.42, 250)
    await wait('paused')
    await $('#resume').click()
    await wait('done')
    assert.equal(await $('.poster').getAttribute('data-theme'), 'forest')
    await $('#prompt').fill('wait 1200; use sunset')
    await $('#prompt').press('Enter')
    await wait('running')
    await $('#stop').click()
    await wait('idle')
    assert.equal(await $('.poster').getAttribute('data-theme'), 'forest')
    await $('#config').click()
    await $('#guide').check()
    await $('#apply').click()
    await $('#prompt').fill('use sunset')
    await $('#prompt').press('Enter')
    await wait('error')
    assert.equal(await $('.poster').getAttribute('data-theme'), 'forest')
    await $('#language').click()
    const otherLang = lang.startsWith('zh') ? 'en' : 'zh-CN'
    await page.waitForFunction(
      (l) => document.documentElement.lang === l && document.body.dataset.ready === 'yes',
      otherLang,
      { timeout: 5000 },
    )
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    console.log(lang, width, url === standalone ? 'standalone' : 'dev server', 'OK')
    await page.close()
  }
  assert.deepEqual(failures, [])
} finally {
  await browser.close()
  server.close()
}
