import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright-core'

const goal = 'Set the poster palette to sunset and the title to Twin Peaks.'
const plannerKey = 'dual-brain-fixture-key'
const plannerModel = 'deepseek-v4.1-flash-1017'
const plannerDone = 'Planner confirmed both poster changes.'
let scenario = 'verified'
const calls = []
const errors = []

// Exercise the regular Electron app and its HTTP clients. The fixture uses
// two API paths and decides from the visible practice canvas state.
const server = createServer(async (req, res) => {
  try {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const planner = req.url === '/planner/v1/chat/completions'
    let state, focusedTarget
    if (planner) {
      assert.equal(req.headers.authorization, 'Bearer ' + plannerKey)
      assert.equal(body.model, plannerModel)
      assert.deepEqual(body.thinking, { type: 'disabled' })
      const input = JSON.parse(body.messages.at(-1).content)
      assert.equal(input.currentRequest, goal)
      const { themeLabel, currentTitle } = input.practiceCanvasControls
      focusedTarget = input.practiceCanvasControls.focusedTarget
      state = { theme: themeLabel, title: currentTitle }
    } else {
      assert.equal(req.url, '/decider/v1/decisions')
      assert.equal(req.headers.authorization, undefined)
      assert.equal(body.model, 'valen-4b')
      assert.deepEqual(
        body.questions.map(({ name, type }) => [name, type]),
        [['goal_status', 'choice']],
      )
      const input = JSON.parse(body.input)
      assert.deepEqual(Object.keys(input), ['goal', 'visibleState'])
      assert.equal(input.goal, goal)
      state = input.visibleState
    }
    const sunsetSelected = /^(日落|Sunset)$/.test(state.theme)
    if (!planner) assert(sunsetSelected)
    const stage = !sunsetSelected ? 'initial' : state.title === 'Twin Peaks' ? 'finished' : 'partial'
    if (planner) assert.equal(focusedTarget, { initial: null, partial: 'dusk', finished: 'title' }[stage])
    const choice = stage === 'finished' ? 'complete' : 'incomplete'
    const call = { scenario, provider: planner ? 'planner' : 'valen', stage, choice }
    calls.push(call)
    const actions =
      stage === 'initial'
        ? [{ name: 'click', target: 'dusk' }]
        : stage === 'partial'
          ? [
              { name: 'click', target: 'title' },
              { name: 'key', key: 'primary+a' },
              { name: 'type', text: 'Twin Peaks' },
            ]
          : [{ name: 'done', text: plannerDone }]
    const response = planner
      ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ actions }) } }] }
      : {
          answers: [
            { name: 'goal_status', type: 'choice', choice, probabilities: [{ value: choice, probability: 0.99 }] },
          ],
        }
    let ms = planner ? { initial: 0, partial: 650, finished: 1200 }[stage] : 10
    if (scenario === 'timeout' && stage === 'finished') ms = planner ? 1900 : 5000
    if (scenario === 'takeover' && stage === 'partial') ms = 5000
    const timer = setTimeout(() => {
      call.replied = true
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(response))
    }, ms)
    res.once('close', () => {
      clearTimeout(timer)
      if (!res.writableEnded) call.cancelled = true
    })
  } catch (error) {
    errors.push(error)
    res.writeHead(500).end('Unexpected request')
  }
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const endpoint = 'http://127.0.0.1:' + server.address().port
const profile = await mkdtemp(join(tmpdir(), 'open-skydive-dual-brain-'))
const flags = ['--user-data-dir=' + profile, '--disable-gpu', '--disable-dev-shm-usage']
if (process.platform === 'darwin') flags.push('--use-mock-keychain')
if (process.env.SKYDIVE_TEST_NO_SANDBOX === '1') flags.push('--no-sandbox')
const executable = process.env.SKYDIVE_TEST_EXECUTABLE
let app
try {
  app = await _electron.launch({
    executablePath: executable || createRequire(import.meta.url)('electron'),
    args: executable ? flags : [...flags, '.'],
    env: {
      ...process.env,
      BASE_URL: endpoint + '/planner',
      AUTH_TOKEN: plannerKey,
      SKYDIVE_MODEL: plannerModel,
      SKYDIVE_ALTERNATE_MODEL: 'gpt-5-mini',
      VALEN_API_URL: endpoint + '/decider',
      VALEN_API_KEY: '',
      VALEN_DISABLED: '0',
      VALEN_MODEL: 'valen-4b',
      SKYDIVE_GOAL_DECIDER: 'valen',
    },
  })
  const page = await app.firstWindow()
  const $ = (id) => page.locator('#' + id)
  const boot = () => page.evaluate(() => window.sky.call('boot'))
  const waitPhase = (phase) =>
    page.waitForFunction((phase) => document.querySelector('#feedback').dataset.phase === phase, phase, {
      timeout: 10000,
    })
  const capture = async (name) => {
    if (process.env.SKYDIVE_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.SKYDIVE_SCREENSHOTS, name + '.png') })
  }
  const waitCall = async (provider, stage, field) => {
    for (let attempt = 0; attempt < 300; attempt++) {
      const call = calls.find((c) => c.scenario === scenario && c.provider === provider && c.stage === stage)
      if (call && (!field || call[field])) return call
      await sleep(10)
    }
    assert.fail(`Missing ${provider} ${stage} ${field ?? 'call'} during ${scenario}`)
  }
  const submit = async () => {
    await $('prompt').fill(goal)
    await $('prompt').press('Enter')
  }
  await page.waitForSelector('body[data-ready=yes]')
  await page.bringToFront()
  await $('config').press('Enter')
  await $('mode').selectOption('vision')
  assert.equal(await $('verifyGoal').isChecked(), false)
  assert(await $('verifyGoal').isVisible())
  assert.equal(await $('incremental').isChecked(), false)
  await $('incremental').check()
  await $('guide').check()
  assert(await $('verifyGoal').isHidden())
  await $('guide').uncheck()
  await $('mode').selectOption('alternate')
  assert(await $('verifyGoal').isHidden())
  assert(await $('incremental').isHidden())
  await $('mode').selectOption('vision')
  assert.equal(await $('incremental').isChecked(), false)
  await $('incremental').check()
  await $('speed').selectOption('fast')
  await $('verifyGoal').check()
  assert(await $('incremental').isHidden())
  assert.equal(await $('incremental').isChecked(), false)
  assert(
    (await $('notice').textContent()).includes('Valen (' + endpoint) ||
      (await $('notice').textContent()).includes('Valen（' + endpoint),
  )
  await capture('01-settings')
  await $('apply').press('Enter')
  await page.waitForFunction(() => document.querySelector('#settings').hidden)
  assert.equal((await boot()).settings.verifyGoal, true)
  assert.equal((await boot()).settings.incremental, false)
  assert(!JSON.stringify(await boot()).includes(plannerKey))

  await submit()
  const partial = await waitCall('valen', 'partial', 'replied')
  assert.equal(partial.choice, 'incomplete')
  assert.equal(await $('title').inputValue(), 'Above it all')
  await capture('02-partial')
  await waitPhase('done')
  assert.match(await $('status').textContent(), /Valen/)
  assert.equal(await $('title').inputValue(), 'Twin Peaks')
  assert.equal((await waitCall('valen', 'finished', 'replied')).choice, 'complete')
  await waitCall('planner', 'finished', 'cancelled')
  await capture('03-verified')
  console.log(
    'Verified: partial evidence continued to the second change, then Valen won and cancelled the final planner call.',
  )

  scenario = 'timeout'
  await $('reset').press('Enter')
  await submit()
  await waitCall('valen', 'finished', 'cancelled')
  await waitPhase('done')
  assert.match(await $('status').textContent(), /Planner confirmed/)
  await capture('04-timeout')
  console.log('Timeout: the Decider request was cancelled and the planner completed the task.')

  scenario = 'takeover'
  await $('reset').press('Enter')
  await submit()
  await waitCall('valen', 'partial')
  await waitCall('planner', 'partial')
  await $('title').press('Shift')
  await waitPhase('paused')
  await waitCall('planner', 'partial', 'cancelled')
  await waitCall('valen', 'partial', 'cancelled')
  assert.equal(await $('title').inputValue(), 'Above it all')
  await capture('05-takeover')
  console.log(
    'Takeover: a physical-input event in the canvas cancelled both requests, leaving the second change unapplied.',
  )

  scenario = 'disabled'
  await $('config').press('Enter')
  await $('verifyGoal').uncheck()
  await $('apply').press('Enter')
  await page.waitForFunction(() => document.querySelector('#settings').hidden)
  assert.equal((await boot()).settings.verifyGoal, false)
  await $('reset').press('Enter')
  await submit()
  await waitPhase('done')
  assert.equal(calls.filter((c) => c.scenario === 'disabled' && c.provider === 'valen').length, 0)
  assert.deepEqual(errors, [])
  console.log('Disabled: the planner completed the task without sending a Decider request.')
} catch (error) {
  console.error('Fixture requests:', calls)
  if (errors.length) console.error('Fixture errors:', errors)
  const window = app?.windows()[0]
  if (window)
    console.error(
      'Last UI state:',
      await window.locator('#feedback').getAttribute('data-phase'),
      await window.locator('#status').textContent(),
    )
  throw error
} finally {
  await app?.close()
  server.close()
  server.closeAllConnections()
  await rm(profile, { recursive: true, force: true })
}
