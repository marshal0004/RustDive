import assert from 'node:assert/strict'

// Exercise the renderer through the same IPC events as Electron. Stub media
// before navigation so this check never asks for a microphone or screen.
export async function checkIncrementalUI(browser, origin, lang) {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/ui/media.mjs', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export async function openMic(){return true} export function endMic(){} export function endCapture(){} export function getFrame(){}',
    }),
  )
  await page.addInitScript(() => {
    const fresh = new URLSearchParams(location.search).has('fresh')
    const empty = {
      settings: { mode: 'local', desktop: false, speed: 'normal' },
      connection: { source: 'default' },
    }
    const routes = {
      deepseek: { model: 'deepseek-flash', endpoint: 'https://vision.invalid' },
      gemini: { model: 'gemini-4-live' },
    }
    window.calls = []
    window.sky = {
      listen(callback) {
        window.receive = callback
      },
      reply() {},
      async call(op, data) {
        window.calls.push(op)
        if (op === 'boot' && fresh) return empty
        if (op === 'boot')
          return {
            ...empty,
            voice: true,
            vision: true,
            live: true,
            endpoint: 'https://planner.invalid',
            model: 'deepseek-v4.1-flash',
            textOnly: true,
            alternate: { model: 'deepseek-reasoner', textOnly: true },
            ...routes,
            goalVerifier: { name: 'Valen', endpoint: 'https://verifier.invalid' },
          }
        if (op === 'saveConnection')
          return { ...empty, [data.provider]: routes[data.provider], connection: { source: 'session' } }
        if (op === 'configure') {
          window.applied = data
          window.receive('configured', data)
        }
        if (op === 'mic' && data) return 16000
        if (op === 'mic') window.receive('endMic')
        if (op === 'selectRegion') return { width: 640, height: 480 }
      },
    }
  })
  const $ = (id) => page.locator('#' + id)
  const route = (provider) => $('voiceRoutes').locator('[data-provider="' + provider + '"]')
  const emit = (op, data) => page.evaluate(([op, data]) => window.receive(op, data), [op, data])
  const url = origin + '/ui/index.html?lang=' + lang
  await page.goto(url + '&fresh')
  await page.waitForSelector('body[data-ready=yes]')
  await $('connection').click()
  assert.equal(await $('mode').inputValue(), 'local')
  await route('deepseek').click()
  assert.equal(await $('provider').inputValue(), 'deepseek')
  assert.equal(await $('modelId').inputValue(), 'deepseek-flash')
  await $('apiKey').fill('dummy-local-fixture')
  await route('gemini').click()
  assert.equal(await $('apiKey').inputValue(), '')
  assert.equal(await $('provider').inputValue(), 'gemini')
  assert.equal(await $('modelId').inputValue(), 'gemini-4-live')
  assert.equal(await $('mode').inputValue(), 'local')
  assert.match(await $('testNote').innerText(), /charges|费用/i)
  await $('apiKey').fill('dummy-local-fixture')
  await $('saveConnection').click()
  await page.waitForFunction(() => document.getElementById('mode').value === 'gemini')
  assert.equal(await $('apiKey').inputValue(), '')
  assert.equal(await $('incremental').isChecked(), false)
  assert.match(await $('notice').innerText(), /charges|费用/i)
  await $('fastVoice').click()
  assert.equal(await $('speed').inputValue(), 'fast')
  assert(await $('incremental').isChecked())
  assert(await $('fastVoice').isHidden())
  assert(
    await page.evaluate(() =>
      window.calls.every((op) => ['boot', 'anchors', 'pause', 'saveConnection'].includes(op)),
    ),
  )
  await $('apply').click()
  const applied = await page.evaluate(() => window.applied)
  assert(applied.incremental && !applied.desktop && !applied.fastClicks && !applied.verifyGoal)
  assert.equal(applied.liveProvider, 'gemini')
  assert.equal(applied.speed, 'fast')
  assert.equal(await $('mic').getAttribute('aria-pressed'), 'false')

  await page.goto(url)
  await page.waitForSelector('body[data-ready=yes]')
  await $('config').click()
  assert(await $('incremental').isHidden())
  assert(await $('fastVoice').isHidden())
  await route('deepseek').click()
  assert.equal(await $('mode').inputValue(), 'deepseek')
  await $('fastVoice').click()
  assert(await $('incremental').isChecked())
  assert.equal(await $('speed').inputValue(), 'fast')
  await $('speed').selectOption('normal')
  assert(await $('incremental').isChecked())
  assert(await $('fastVoice').isVisible())
  await route('gemini').click()
  assert.equal(await $('incremental').isChecked(), false)
  assert.equal(await $('mode').inputValue(), 'gemini')
  assert(await page.evaluate(() => !window.applied))
  await $('mode').selectOption('live')
  assert(await $('incremental').isHidden())
  assert(await $('fastVoice').isHidden())
  for (const mode of ['vision', 'alternate', 'deepseek', 'gemini', 'vision']) {
    await $('mode').selectOption(mode)
    assert(await $('incremental').isVisible())
    assert.equal(await $('fastVoice').isVisible(), ['deepseek', 'gemini'].includes(mode))
    assert.equal(await $('incremental').isChecked(), false)
    const note = await $('incrementalNote').innerText()
    assert.match(note, lang === 'en' ? /approval/ : /审批/)
    if (mode === 'gemini') assert.match(note, /Gemini Live/)
    else {
      assert.match(note, /charges|额外计费/)
      assert.match(note, mode === 'deepseek' ? /screenshot|截图/ : /canvas|画布/)
    }
    await $('incremental').check()
  }
  await $('verifyGoal').check()
  assert(await $('incremental').isHidden())
  await $('verifyGoal').uncheck()
  assert.equal(await $('incremental').isChecked(), false)
  await $('incremental').check()
  await $('target').selectOption('desktop')
  assert.equal(await $('incremental').isChecked(), false)
  assert.match(await $('incrementalNote').innerText(), /OCR/)
  await $('incremental').check()
  await $('crop').click()
  assert.equal(await $('incremental').isChecked(), false)
  await $('target').selectOption('lab')
  await $('incremental').check()
  await $('apply').click()
  assert(await page.evaluate(() => window.applied.incremental && !window.applied.verifyGoal))

  const mark = { name: 'mark', x: 300, y: 400, width: 100, height: 40, shape: 'circle', color: 'blue' }
  const hint = { ...mark, preview: true }
  const previews = page.locator('#ink .preview')
  const annotations = page.locator('#ink .annotation:not(.preview)')
  await emit('request', { op: 'perform', id: 1, value: { action: mark } })
  await emit('voicePreview', hint)
  assert.equal(await previews.count(), 0)
  await $('mic').click()
  await page.waitForSelector('#mic[aria-pressed="true"]')
  await emit('transcript', { text: 'click Save', final: false })
  for (const step of ['preparing', 'planning', 'located']) {
    await emit('voiceStage', step)
    assert(await $('voiceStage').isVisible())
    assert.equal(await $('prompt').getAttribute('placeholder'), 'click Save')
  }
  await emit('voiceStage', '')
  assert(await $('voiceStage').isHidden())
  await emit('voicePreview', { name: 'clear' })
  await emit('voicePreview', mark)
  await emit('voicePreview', hint)
  await emit('voicePreview', { ...hint, x: 360 })
  assert.equal(await previews.count(), 1)
  await emit('voicePreview', { name: 'clearPreview' })
  assert.equal(await previews.count(), 0)
  assert.equal(await annotations.count(), 1)
  await $('prompt').fill('draft')
  await emit('voiceStage', 'planning')
  assert(await $('voiceStage').isHidden())
  assert.equal(await $('prompt').inputValue(), 'draft')
  await $('prompt').fill('')
  await emit('voicePreview', hint)
  await emit('state', { phase: 'review', id: 5, text: 'Check action', review: 'Confirm?' })
  await emit('voiceStage', 'located')
  await emit('voicePreview', hint)
  assert(await $('voiceStage').isHidden())
  assert(await $('review').isVisible())
  assert.equal(await $('why').textContent(), 'Confirm?')
  assert.equal(await previews.count(), 0)
  await emit('state', { phase: 'idle' })
  await emit('voicePreview', hint)
  await emit('endMic')
  assert.equal(await previews.count(), 0)
  assert.equal(await annotations.count(), 1)
  const config = await page.evaluate(() => window.applied)
  await page.setViewportSize({ width: 510, height: 720 })
  for (const override of [{ desktop: true, modelSlot: 'deepseek' }, { incremental: false }]) {
    await emit('configured', { ...config, ...override })
    await $('mic').click()
    await page.waitForSelector('#mic[aria-pressed="true"]')
    await emit('voicePreview', hint)
    assert.equal(await previews.count(), 0)
    if (override.desktop) {
      const height = () => $('dock').evaluate((node) => node.offsetHeight)
      const idle = await height()
      for (const stage of ['preparing', 'planning', 'located', '']) {
        await emit('voiceStage', stage)
        assert.equal(await height(), idle)
      }
      const compact = { phase: 'thinking', text: 'Click Sunset. '.repeat(12), compactVoice: true }
      for (const phase of ['running', 'review', 'done']) {
        await emit('state', { phase: 'idle' })
        await emit('state', compact)
        await emit('voiceStage', '')
        assert.equal(await height(), idle)
        assert.equal(await $('feedback').getAttribute('data-phase'), 'thinking')
        assert(await $('feedback').isHidden())
        assert(await $('stop').isVisible())
        assert(await $('voiceStage').isVisible())
        assert.match(await $('voiceStage').innerText(), /Planning|正在规划/)
        await emit('state', { phase, text: 'Next', compactVoice: true })
        assert(await $('voiceStage').isHidden())
        assert(await $('feedback').isVisible())
        assert.equal(await $('review').isVisible(), phase === 'review')
      }
      // An earlier result can still occupy part of the captured screen.
      const previous = await height()
      assert(previous > idle)
      await emit('state', compact)
      assert.equal(await height(), previous)
      await $('stop').click()
      assert(await page.evaluate(() => window.calls.includes('stop')))
      await emit('cancel')
      assert(await $('voiceStage').isHidden())
      assert.equal(await height(), idle)
      await emit('state', { phase: 'thinking', text: 'Regular request' })
      assert(await $('feedback').isVisible())
      assert(await $('voiceStage').isHidden())
    }
    await emit('endMic')
  }
  assert.deepEqual(errors, [])
  await page.close()
  console.log(lang, 'incremental speech consent, hints and canvas isolation OK')
}
