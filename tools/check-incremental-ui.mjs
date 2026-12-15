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
  assert(await $('continuous').isVisible())
  assert.equal(await $('continuous').isChecked(), false)
  assert(await $('fastVoice').isHidden())
  assert(
    await page.evaluate(() =>
      window.calls.every((op) => ['boot', 'anchors', 'pause', 'saveConnection'].includes(op)),
    ),
  )
  await $('apply').click()
  const applied = await page.evaluate(() => window.applied)
  assert(applied.incremental && !applied.desktop && !applied.fastClicks && !applied.verifyGoal)
  assert.equal(applied.continuous, false)
  assert.equal(applied.prelocate, false)
  assert.equal(applied.liveProvider, 'gemini')
  assert.equal(applied.speed, 'fast')
  assert.equal(await $('mic').getAttribute('aria-pressed'), 'false')

  await page.goto(url)
  await page.waitForSelector('body[data-ready=yes]')
  await $('config').click()
  assert(await $('incremental').isHidden())
  assert(await $('continuous').isHidden())
  assert(await $('fastVoice').isHidden())
  await route('deepseek').click()
  assert.equal(await $('mode').inputValue(), 'deepseek')
  await $('fastVoice').click()
  assert(await $('incremental').isChecked())
  assert.equal(await $('speed').inputValue(), 'fast')
  const continuousNote = await $('continuousNote').innerText()
  assert.match(continuousNote, lang === 'en' ? /Desktop clicks still need your approval/ : /桌面点击仍需你确认/)
  assert.match(continuousNote, lang === 'en' ? /not undone automatically/ : /不会自动撤销/)
  assert.match(continuousNote, /then/)
  await $('continuous').check()
  await $('instructions').fill('Local test only')
  assert(await $('continuous').isHidden())
  await $('instructions').fill('')
  assert.equal(await $('continuous').isChecked(), false)
  await $('continuous').check()
  await $('incremental').uncheck()
  assert(await $('continuous').isHidden())
  await $('incremental').check()
  assert.equal(await $('continuous').isChecked(), false)
  await $('continuous').check()
  await $('speed').selectOption('normal')
  assert(await $('incremental').isChecked())
  assert(await $('continuous').isHidden())
  assert.equal(await $('continuous').isChecked(), false)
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
  await $('speed').selectOption('fast')
  assert(await $('continuous').isHidden())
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
  const stages = {
    following: lang === 'en' ? 'Listening for the next step' : '等待后半句',
    revising: lang === 'en' ? 'Instruction updated' : '已更新指令',
    checking: lang === 'en' ? 'Checking results' : '核对结果',
  }
  for (const step of ['preparing', 'planning', 'located', ...Object.keys(stages)]) {
    await emit('voiceStage', step)
    assert(await $('voiceStage').isVisible())
    if (stages[step]) assert.equal(await $('voiceStage').innerText(), stages[step])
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
      for (const stage of ['preparing', 'planning', 'located', ...Object.keys(stages), '']) {
        await emit('voiceStage', stage)
        assert.equal(await height(), idle)
      }
      const compact = { phase: 'thinking', text: 'Click Sunset. '.repeat(12), compactVoice: true }
      for (const phase of ['running', 'review', 'done']) {
        await emit('state', { phase: 'idle' })
        await emit('state', compact)
        await emit('voiceStage', 'checking')
        assert.equal(await $('voiceStage').innerText(), stages.checking)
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
  for (const text of [
    '屏幕帧已过期，请重新下令',
    '指令已更改，请核对已执行的步骤',
    '未能确认目标变化，请检查屏幕',
    '目标已变化，请重新下令',
    '无法确认后续步骤，请重新下令',
  ]) {
    await emit('state', { phase: 'error', text })
    const shown = await $('status').innerText()
    if (lang === 'en') assert.match(shown, /^[A-Za-z][^\p{Script=Han}]+$/u)
    else assert.equal(shown, text)
  }

  // Each expansion of scope must start with a fresh opt-in. The speed
  // shortcut alone must never allow a step to run before the user finishes.
  await page.goto(url)
  await page.waitForSelector('body[data-ready=yes]')
  await $('config').click()
  await route('gemini').click()
  await $('fastVoice').click()
  await $('continuous').check()
  await route('deepseek').click()
  assert(await $('continuous').isHidden())
  await $('fastVoice').click()
  assert.equal(await $('continuous').isChecked(), false)
  await $('continuous').check()
  assert(await $('prelocate').isHidden())
  await $('target').selectOption('desktop')
  assert(await $('continuous').isHidden())
  await $('fastVoice').click()
  assert.equal(await $('continuous').isChecked(), false)
  assert(await $('prelocate').isHidden())
  await $('continuous').check()
  const prelocateNote = await $('prelocateNote').innerText()
  assert.match(prelocateNote, lang === 'en' ? /microphone sends one screenshot/ : /打开麦克风.*一张截图/)
  assert.match(prelocateNote, lang === 'en' ? /same model.*charges.*30 seconds.*approval/ : /同一模型.*费用.*30 秒.*确认/)
  assert.equal(await $('prelocate').isChecked(), false)
  await $('prelocate').check()
  await $('quick').uncheck()
  assert.equal(await $('prelocate').isChecked(), false)
  await $('prelocate').check()
  await $('crop').click()
  assert.equal(await $('prelocate').isChecked(), false)
  await $('fastVoice').click()
  assert.equal(await $('continuous').isChecked(), false)
  await $('continuous').check()
  await $('prelocate').check()
  await $('fullScreen').click()
  assert.equal(await $('prelocate').isChecked(), false)
  await $('fastVoice').click()
  assert.equal(await $('continuous').isChecked(), false)
  await $('guide').check()
  await $('continuous').check()
  assert(await $('prelocate').isHidden())
  await $('guide').uncheck()
  assert.equal(await $('continuous').isChecked(), false)
  await $('continuous').check()
  await $('prelocate').check()
  await route('gemini').click()
  assert.equal(await $('prelocate').isChecked(), false)
  await $('fastVoice').click()
  await $('continuous').check()
  await $('prelocate').check()
  await $('localOcr').check()
  await $('fastVoice').click()
  await $('continuous').check()
  assert(await $('prelocate').isHidden())
  assert.equal(await $('prelocate').isChecked(), false)
  await route('deepseek').click()
  await $('fastVoice').click()
  await $('fastClicks').check()
  await $('continuous').check()
  assert(await $('fastClicks').isHidden())
  assert.equal(await $('fastClicks').isChecked(), false)
  await $('prelocate').check()
  await $('continuous').uncheck()
  assert(await $('prelocate').isHidden())
  await $('continuous').check()
  assert.equal(await $('prelocate').isChecked(), false)
  await $('prelocate').check()
  await $('apply').click()
  const consent = await page.evaluate(() => window.applied)
  assert(consent.continuous && consent.incremental && consent.desktop)
  assert(consent.prelocate && !consent.localOcr)
  assert.equal(consent.fastClicks, false)
  assert.equal(consent.countdown, false)
  assert.equal(consent.modelSlot, 'deepseek')
  assert.equal(consent.speed, 'fast')
  await $('config').click()
  assert(await $('continuous').isChecked())
  assert.equal(await $('prelocate').isChecked(), false)
  await $('continuous').uncheck()
  await $('apply').click()
  assert(await page.evaluate(() => !window.applied.prelocate && !window.applied.continuous && window.applied.incremental))
  assert.deepEqual(errors, [])
  await page.close()
  console.log(lang, 'incremental speech consent, hints and canvas isolation OK')
}
