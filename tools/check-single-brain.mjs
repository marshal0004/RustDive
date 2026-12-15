// Exercise the actual worklet, ASR, planner and canvas. No desktop control.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { _electron } from 'playwright-core'
import { loadConfig } from '../desktop/config.mjs'
import { voiceIntent } from '../desktop/voice-intent.mjs'

const usage = [
  'node tools/check-single-brain.mjs --audio click-sunset.wav [--baseline] [--env .env --route text|vision|gemini]',
  'Use a synthetic "Click Sunset" WAV with trailing silence. Default: local DeepSeek fixture and installed speech pack.',
  '--baseline keeps the same fast settings and leaves incremental planning off.',
  '--env enables a billable provider test. Text sends the transcript and practice controls. DeepSeek Vision also receives images. Gemini Live receives audio and canvas frames.',
  'ms reports elapsed times from the microphone button. timings reports individual app durations.',
].join('\n')

const report = { route: 'mock', stage: 'arguments', ms: {}, timings: {} }
let app, server, profile, firstReceipt
function check(ok, stage) {
  if (!ok) {
    report.stage = stage
    throw Error()
  }
}

async function fixture() {
  report.fixtureRequests = 0
  server = createServer(async (req, res) => {
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      const { currentRequest, practiceCanvasControls: canvas } = JSON.parse(body.messages.at(-1).content)
      const intent = voiceIntent(currentRequest)
      if (
        req.url !== '/v1/chat/completions' ||
        req.headers.authorization !== 'Bearer fixture-only' ||
        body.model !== 'deepseek-v4.1-flash' ||
        intent?.target !== 'dusk' ||
        intent.gesture !== 'click' ||
        !canvas?.dusk ||
        !['sea', 'dusk'].includes(canvas.selected)
      )
        throw Error()
      firstReceipt ??= Date.now()
      report.fixtureRequests++
      const actions =
        canvas.selected === 'dusk'
          ? [{ name: 'done', text: 'Sunset is selected.' }]
          : [{ name: 'click', target: 'dusk' }]
      const choices = [{ finish_reason: 'stop', message: { content: JSON.stringify({ actions }) } }]
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices }))
    } catch {
      report.unexpectedRequest = true
      res.writeHead(400).end()
    }
  })
  await new Promise((ready, reject) => server.once('error', reject).listen(0, '127.0.0.1', ready))
  return { BASE_URL: 'http://127.0.0.1:' + server.address().port, AUTH_TOKEN: 'fixture-only' }
}

async function environment(path, route) {
  // Override unrelated credentials even if Electron reads a project .env.
  const env = {
    SKYDIVE_TIMINGS: '1',
    VALEN_DISABLED: '1',
    SKYDIVE_ALTERNATE_MODEL: '',
    SKYDIVE_MODEL: 'deepseek-v4.1-flash',
    BASE_URL: '',
    AUTH_TOKEN: '',
    OPENAI_API_KEY: '',
    GEMINI_API_KEY: '',
    DEEPSEEK_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    CHAT_BASE_URL: '',
    OPENROUTER_API_KEY: '',
  }
  for (const key of [
    'PATH',
    'HOME',
    'USER',
    'LANG',
    'LC_ALL',
    'TMPDIR',
    'DISPLAY',
    'XAUTHORITY',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'LD_LIBRARY_PATH',
    'SKYDIVE_ASR_DIR',
    'SystemRoot',
    'TEMP',
    'USERPROFILE',
  ])
    if (process.env[key]) env[key] = process.env[key]
  if (!path) return { ...env, ...(await fixture()) }
  const config = loadConfig(path, {})
  if (config.voicePath) env.SKYDIVE_ASR_DIR = config.voicePath
  if (route === 'gemini') {
    check(config.geminiKey, 'missing Gemini key')
    for (const key of ['https_proxy', 'HTTPS_PROXY', 'no_proxy', 'NO_PROXY'])
      if (process.env[key]) env[key] = process.env[key]
    env.GEMINI_API_KEY = config.geminiKey
  } else if (route === 'vision') {
    check(config.deepseekKey, 'missing DeepSeek vision key')
    env.DEEPSEEK_API_KEY = config.deepseekKey
  } else {
    const model = config.textOnly ? config : config.alternate
    check(config.token && model?.textOnly, 'missing DeepSeek text profile')
    env.BASE_URL = config.responses.href
    env.AUTH_TOKEN = config.token
    env.SKYDIVE_MODEL = model.model
  }
  return env
}

async function run({ audio, env, route = 'text', baseline = false }) {
  check(audio && ['text', 'vision', 'gemini'].includes(route) && (route === 'text' || env), 'arguments')
  report.route = env ? route : 'mock'
  report.incremental = !baseline
  report.stage = 'audio fixture'
  const wave = await readFile(audio)
  check(
    wave.length > 44 && wave.toString('ascii', 0, 4) === 'RIFF' && wave.toString('ascii', 8, 12) === 'WAVE',
    'invalid WAV',
  )
  report.stage = 'configuration'
  const childEnv = await environment(env, route)
  profile = await mkdtemp(join(tmpdir(), 'skydive-single-brain-'))
  const flags = [
    '--user-data-dir=' + profile,
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + resolve(audio) + '%noloop',
  ]
  if (process.platform === 'darwin') flags.push('--use-mock-keychain')
  if (process.env.SKYDIVE_TEST_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const exe = process.env.SKYDIVE_TEST_EXECUTABLE
  report.stage = 'Electron launch'
  app = await _electron.launch({
    executablePath: exe || createRequire(import.meta.url)('electron'),
    args: exe ? flags : [...flags, '.'],
    env: childEnv,
    timeout: 30000,
  })
  app.on('console', (message) => {
    const match = /^timing ([a-zA-Z]+) (\d+)$/.exec(message.text())
    if (match) report.timings[match[1]] ??= Number(match[2])
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  const $ = (id) => page.locator('#' + id)
  await page.waitForSelector('body[data-ready=yes]')
  await page.bringToFront()
  report.stage = 'practice setup'
  const boot = () => page.evaluate(() => window.sky.call('boot'))
  const before = await boot()
  check(
    !before.settings.desktop && (route === 'gemini' || before.voice),
    'practice or speech pack unavailable',
  )
  await $('config').press('Enter')
  check((await $('target').inputValue()) === 'lab', 'desktop mode blocked')
  await $('mode').selectOption({ gemini: 'gemini', vision: 'deepseek', text: 'vision' }[route])
  await $('speed').selectOption('fast')
  check(!(await $('incremental').isChecked()), 'default consent')
  if (!baseline) await $('incremental').check()
  await $('apply').press('Enter')
  await $('settings').waitFor({ state: 'hidden' })
  const { settings } = await boot()
  if (route === 'vision') check(settings.modelSlot === 'deepseek' && !settings.localOcr, 'vision profile')
  check(
    !settings.desktop &&
      settings.incremental === !baseline &&
      !settings.verifyGoal &&
      settings.speed === 'fast',
    'single-model consent',
  )
  check((await page.locator('.poster').getAttribute('data-theme')) === 'sea', 'initial canvas')
  report.stage = 'speech'
  await page.evaluate(() => {
    const trace = (window.trace = { ms: {}, clicks: 0 })
    let start
    const at = (name) => (trace.ms[name] ??= Math.round(performance.now() - start))
    document.querySelector('#mic').addEventListener(
      'click',
      () => {
        trace.wallStart = Date.now()
        start = performance.now()
      },
      { once: true, capture: true },
    )
    document.querySelector('#scene').addEventListener(
      'click',
      (event) => {
        trace.clicks++
        if (event.target.closest('[data-target]')?.dataset.target !== 'dusk') trace.wrongTarget = true
        at('click')
      },
      true,
    )
    window.sky.listen((op, data) => {
      if (start === undefined) return
      if (op === 'transcript') at(data.final ? 'endpoint' : 'firstPartial')
      if (op === 'voiceStage' && data === 'planning') at('earlyRequest')
      if (op === 'voicePreview' && data.name === 'mark') at('preview')
      if (op === 'request' && data.op === 'perform' && data.value.action.name === 'click') {
        at('dispatch')
        if (document.querySelector('#ink .preview')) trace.stalePreview = true
      }
      if (op === 'state' && data.phase === 'done') {
        at('done')
        trace.requests = data.report?.requests?.length
      }
      if (op === 'state' && ['error', 'paused', 'review'].includes(data.phase)) trace.interrupted = data.phase
    })
  })
  await $('mic').press('Enter')
  const finished = await page
    .waitForFunction(
      () =>
        window.trace.ms.done != null ||
        ['error', 'review', 'paused'].includes(document.querySelector('#feedback').dataset.phase),
      null,
      { timeout: 60000 },
    )
    .then(
      () => true,
      () => false,
    )
  const { wallStart, ...trace } = await page.evaluate(() => window.trace)
  Object.assign(report, trace)
  const ms = report.ms
  // The localhost fixture records when the POST actually arrives, including
  // in baseline mode where no pre-endpoint planning event is emitted.
  if (firstReceipt != null) ms.fixtureReceived = firstReceipt - wallStart
  check(finished && ms.done != null, 'speech or planner failed')
  check(!report.stalePreview && !report.wrongTarget && report.clicks === 1, 'unexpected canvas action')
  check(
    ms.endpoint <= ms.dispatch && ms.dispatch <= ms.click && ms.click <= ms.done,
    'action before endpoint',
  )
  check((await page.locator('.poster').getAttribute('data-theme')) === 'dusk', 'Sunset not selected')
  if (baseline) {
    check(
      ms.preview == null && ms.earlyRequest == null && report.timings.earlyMatch == null,
      'unexpected early plan in baseline',
    )
  } else if (route !== 'gemini') {
    check(
      ms.firstPartial <= ms.preview && ms.preview <= ms.earlyRequest && ms.earlyRequest < ms.endpoint,
      'missing early plan',
    )
    check(report.timings.earlyMatch != null, 'draft not reused')
  } else {
    check(
      ms.earlyRequest == null && (ms.preview == null || ms.preview <= ms.endpoint),
      'unexpected Gemini draft',
    )
  }
  if (!env)
    check(
      !report.unexpectedRequest && report.fixtureRequests === (baseline ? 2 : 1),
      'unexpected model request count',
    )
  if ((await $('mic').getAttribute('aria-pressed')) === 'true') await $('mic').press('Enter')
  report.stage = 'passed'
}

try {
  const { values } = parseArgs({
    options: {
      audio: { type: 'string' },
      baseline: { type: 'boolean' },
      env: { type: 'string' },
      route: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  if (values.help) console.log(usage)
  else await run(values)
} catch {
  // Never forward launch errors, provider responses or transcribed content.
  if (report.stage === 'arguments') console.error(usage)
  process.exitCode = 1
} finally {
  await app?.close()
  server?.close()
  server?.closeAllConnections()
  if (profile) await rm(profile, { recursive: true, force: true })
  if (process.exitCode || report.stage === 'passed') console.log(JSON.stringify(report))
}
