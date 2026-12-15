// One billable, synthetic desktop trial. Never run this on someone's display.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { _electron } from 'playwright-core'
import { loadConfig } from '../desktop/config.mjs'
import { toPoint } from '../src/actions.mjs'

const usage = [
  'SKYDIVE_PRIVATE_XVFB=$DISPLAY node tools/benchmark-voice-desktop.mjs --route vision|gemini',
  '  --env .env --audio synthetic.wav (--label Sunset | --sequence Sunset,Forest,Inbox)',
  '  --layout 0 [--baseline | --continuous [--prelocate]]',
  'Non-root Linux. Use a private empty Xvfb display with xdotool and a compositor.',
  'One synthetic WAV, up to 30 seconds. Layout 0..5 selects the first target among six buttons.',
  'Use two or three distinct labels for a sequence, e.g. "Click Sunset then click Forest then click Inbox".',
  'Fast, incremental by default. Only in-order, in-bounds proposals receive individual simulated approval.',
  'With --continuous, all but the final step of a sequence may be approved before the endpoint.',
  '--prelocate enables visual prelocation in continuous mode. Include the desired leading silence in the WAV.',
  '--displace removes the button at approval in a continuous single-label trial. Expect zero inputs.',
  'API charges apply. DeepSeek receives images and text. Gemini Live receives images and audio.',
  'Times are relative to the last audible PCM packet observed by Electron (RMS >= 0.01).',
].join('\n')
const report = {
  route: null,
  layout: null,
  stage: 'arguments',
  approved: false,
  hit: false,
  completed: false,
  completionRate: 0,
  fromLastVoiceMs: {},
  timings: {},
}
let app, profile, meter, page, fixture, scene

function check(ok, stage) {
  if (!ok) {
    report.stage = stage
    throw Error()
  }
}
const xdo = (...args) =>
  execFileSync('xdotool', args.map(String), {
    timeout: 3000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

async function privateDisplay() {
  report.stage = 'private Xvfb required'
  const display = process.env.DISPLAY
  check(
    process.platform === 'linux' &&
      process.getuid() > 0 &&
      process.geteuid() > 0 &&
      /^:[0-9]+$/.test(display) &&
      display === process.env.SKYDIVE_PRIVATE_XVFB,
    report.stage,
  )
  const pid = (await readFile('/tmp/.X' + display.slice(1) + '-lock', 'utf8')).trim()
  check(/^\d+$/.test(pid), report.stage)
  const proc = '/proc/' + pid
  const name = (await readFile(proc + '/comm', 'utf8')).trim()
  const args = (await readFile(proc + '/cmdline', 'utf8')).split('\0')
  check(
    ['Xvfb', 'Xvfb-local'].includes(name) &&
      args.includes(display) &&
      (await stat(proc)).uid === process.getuid(),
    report.stage,
  )
  check(/^\d+ \d+$/.test(xdo('getdisplaygeometry')), 'display unavailable')
  const visible = spawnSync('xdotool', ['search', '--onlyvisible', '--name', '.'], {
    timeout: 3000,
    encoding: 'utf8',
  })
  check(visible.status === 1 && !visible.stdout.trim() && !visible.stderr.trim(), 'nonempty Xvfb')
}

function environment(path, route) {
  const config = loadConfig(path, {})
  const env = {
    SKYDIVE_TIMINGS: '1',
    VALEN_DISABLED: '1',
    OPENAI_API_KEY: '',
    AUTH_TOKEN: '',
    BASE_URL: '',
    DEEPSEEK_API_KEY: '',
    GEMINI_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    CHAT_BASE_URL: '',
    OPENROUTER_API_KEY: '',
    XDG_SESSION_TYPE: 'x11',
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
    'LD_LIBRARY_PATH',
    'SKYDIVE_ASR_DIR',
  ]) {
    if (process.env[key]) env[key] = process.env[key]
  }
  if (config.voicePath) env.SKYDIVE_ASR_DIR = config.voicePath
  if (route === 'vision') {
    check(config.deepseekKey, 'missing DeepSeek vision key')
    env.DEEPSEEK_API_KEY = config.deepseekKey
  } else {
    check(config.geminiKey, 'missing Gemini key')
    env.GEMINI_API_KEY = config.geminiKey
    for (const key of ['HTTPS_PROXY', 'https_proxy', 'NO_PROXY', 'no_proxy'])
      if (process.env[key]) env[key] = process.env[key]
  }
  return env
}

// The six controls look alike. The expected label and its bounds are never
// included in a model prompt. Labels are inserted as text, not markup.
async function makeFixture(sequence, layout) {
  const { id, bounds } = await app.evaluate(async ({ BrowserWindow, screen }) => {
    if (screen.getAllDisplays().length !== 1) throw Error()
    const { bounds, scaleFactor } = screen.getPrimaryDisplay()
    if (bounds.width < 960 || bounds.height < 720 || bounds.x || bounds.y || scaleFactor !== 1) throw Error()
    const w = new BrowserWindow({
      ...bounds,
      frame: false,
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    globalThis.benchmarkWindow = w
    const html =
      '<!doctype html><meta charset=utf-8><title>Workspace</title><style>' +
      '*{box-sizing:border-box}body{margin:0;height:100vh;background:#edf1f8;font:22px sans-serif;color:#142742}' +
      'main{position:absolute;top:43%;left:12%;width:76%;padding:3vw;background:white;border-radius:22px}' +
      'section{display:grid;grid-template-columns:repeat(3,1fr);gap:2vw}' +
      'button{border:2px solid #aec2da;border-radius:12px;background:#edf5ff;color:#142742;height:10vh;font:600 24px sans-serif;overflow-wrap:anywhere}' +
      'button[aria-pressed=true]{background:#126549;color:white}p{margin:2vw 0 0;text-align:center}</style>' +
      '<main><section></section><p>Select options</p></main>'
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
    w.showInactive()
    return { id: w.getNativeWindowHandle().readUInt32LE(0), bounds }
  })
  fixture = app.windows().find((p) => p !== page)
  const decoys = ['Sunset', 'Forest', 'Inbox', 'Calendar', 'Search', 'Settings', 'Help'].filter(
    (item) => !sequence.some((label) => item.toLowerCase() === label.toLowerCase()),
  )
  // Rotate the targets across both rows, preserving the single-label layout.
  const indices = sequence.map((_, i) => (layout + i * 4) % 6)
  const labels = Array.from({ length: 6 }, (_, i) => sequence[indices.indexOf(i)] ?? decoys.shift())
  await fixture.evaluate((items) => {
    window.events = []
    for (const text of items) {
      const button = document.createElement('button')
      button.textContent = text
      button.setAttribute('aria-pressed', 'false')
      document.querySelector('section').append(button)
    }
    const buttons = [...document.querySelectorAll('button')]
    document.addEventListener('click', (event) => {
      const b = event.target.closest('button')
      window.events.push({
        click: Date.now(),
        index: buttons.indexOf(b),
        trusted: event.isTrusted,
        duplicate: b?.getAttribute('aria-pressed') === 'true',
      })
      if (!event.isTrusted || !b) return
      b.setAttribute('aria-pressed', 'true')
      const selected = buttons.filter((button) => button.getAttribute('aria-pressed') === 'true')
      document.querySelector('p').textContent =
        'Selected: ' + selected.map((button) => button.textContent).join(', ')
    })
  }, labels)
  const targets = []
  for (const index of indices) {
    const box = await fixture.locator('button').nth(index).boundingBox()
    check(box && box.width > 60 && box.height > 36, 'invalid fixture geometry')
    targets.push({ index, label: labels[index], box })
  }
  return { id, bounds, labels, targets }
}

function readFixture() {
  return {
    events: window.events,
    selected: [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-pressed') === 'true'),
  }
}

function hitsMatch({ events, selected }, targets) {
  return (
    selected.length === 6 &&
    events.length === targets.length &&
    events.every((e, i) => e.trusted && !e.duplicate && e.index === targets[i].index) &&
    selected.every((on, index) => on === targets.some((t) => t.index === index))
  )
}

// Observe packets passively in the main process. The same host wall clock
// timestamps the IPC receipt, the review UI and the actual fixture click.
function observeAudio({ ipcMain, BrowserWindow }, url) {
  const sender = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url).webContents
  const audio = { packets: 0, voiced: 0 }
  const listen = (event, samples) => {
    if (event.sender !== sender || !(samples instanceof Float32Array)) return
    audio.packets++
    let energy = 0
    for (const sample of samples) energy += sample * sample
    if (!samples.length || energy < samples.length * 0.01 ** 2) return
    audio.voiced++
    audio.lastVoice = Date.now()
    audio.firstVoice ??= audio.lastVoice
  }
  ipcMain.on('pcm', listen)
  return () => {
    ipcMain.off('pcm', listen)
    return audio
  }
}
// Replace only microphone acquisition. Chromium's normal getDisplayMedia
// and the app's real AudioWorklet stay intact for the Gemini Live path.
async function injectAudio(wav) {
  const trace = (window.trace = { times: {}, reviews: [], dispatches: [], results: 0 })
  const at = (key) => (trace.times[key] ??= Date.now())
  const ctx = new AudioContext({ sampleRate: 16000 })
  const source = ctx.createBufferSource()
  source.buffer = await ctx.decodeAudioData(Uint8Array.from(atob(wav), (c) => c.charCodeAt(0)).buffer)
  if (source.buffer.duration > 30) throw Error()
  source.onended = () => {
    trace.audioEnded = true
  }
  const dest = ctx.createMediaStreamDestination()
  source.connect(dest)
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    value: async (constraints) => {
      if (!constraints.audio || constraints.video || trace.opened) throw Error()
      trace.opened = true
      return dest.stream
    },
  })
  window.playFixture = async () => {
    await ctx.resume()
    trace.playing = true
    source.start(ctx.currentTime + 0.1)
  }
  window.sky.listen((op, data) => {
    // Entering desktop mode first resets the session and emits a nonempty idle state.
    if (!trace.playing) return
    if (op === 'transcript') at(data.final ? 'endpoint' : 'firstPartial')
    if (op === 'voiceStage' && data === 'planning') at('earlyRequest')
    if (op === 'voiceStage' && data === 'located') at('earlyTarget')
    if (op === 'error') trace.result = 'error'
    if (op !== 'state') return
    if (data.phase === 'review') {
      at('proposal')
      const match = /^点击 \((\d{1,4}), (\d{1,4})\)$/.exec(data.text)
      trace.reviews.push({
        proposal: Date.now(),
        id: data.id,
        countdown: data.countdownMs,
        point: match ? { x: +match[1], y: +match[2] } : null,
      })
    }
    if (data.phase === 'running' && data.kind === 'click') {
      at('dispatch')
      trace.dispatches.push(Date.now())
    }
    if (['done', 'error', 'paused'].includes(data.phase) || (data.phase === 'idle' && data.text)) {
      trace.results++
      trace.result = data.phase
      trace.reason = [
        '目标已变化',
        '未能确认目标变化',
        '未观察到界面变化',
        '语音步骤尚未就绪',
        '屏幕帧已过期',
        'Gemini Live 响应超时',
        '已点击一次',
        '指令已更改',
        '无法确认目标窗口',
        '检测到连续重复',
        '实时画面不可用',
        '实时连接尚未就绪',
        '没有听清',
        '操作与当前语音步骤不符',
      ].find((reason) => data.text?.startsWith(reason))
      trace.requests = data.report?.requests?.length
      at('result')
    }
  })
}

function eligibleTime(i, proposal, endpoint) {
  return (report.continuous && i < scene.targets.length - 1) || endpoint <= proposal
}

async function approve(i) {
  const trace = await page.evaluate(() => window.trace)
  const { point, id, countdown, proposal } = trace.reviews[i]
  const { index, box } = scene.targets[i]
  const pixel = point && toPoint(point, scene.bounds)
  const valid =
    pixel &&
    point.x <= 1000 &&
    point.y <= 1000 &&
    countdown === 0 &&
    trace.reviews.length === i + 1 &&
    trace.dispatches.length === i &&
    eligibleTime(i, proposal, trace.times.endpoint) &&
    pixel.x >= box.x + 6 &&
    pixel.x < box.x + box.width - 6 &&
    pixel.y >= box.y + 6 &&
    pixel.y < box.y + box.height - 6
  if (valid) {
    // A fresh proposal alone is not evidence that the last click landed.
    // Inspect the independent fixture window before every authorization.
    const state = await fixture.evaluate(readFixture)
    check(hitsMatch(state, scene.targets.slice(0, i)), 'unexpected earlier click or selection')
    const onButton = await fixture.evaluate(
      ({ pixel, index }) =>
        document.elementFromPoint(pixel.x, pixel.y) === document.querySelectorAll('button')[index],
      { pixel, index },
    )
    check(onButton && Number(xdo('getwindowfocus')) === scene.id, 'lost fixture focus')
    if (report.displace) {
      // Only the inert test background may replace a reviewed button.
      await fixture.evaluate(async (index) => {
        document.querySelectorAll('button')[index].style.visibility = 'hidden'
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      }, index)
      check(Number(xdo('getwindowfocus')) === scene.id, 'lost fixture focus')
    }
  }
  const approved = await page.evaluate(
    async ({ i, id, accept }) => {
      const t = window.trace
      const review = t.reviews[i]
      if (
        review.id !== id ||
        review.approval ||
        t.result ||
        t.reviews.length !== i + 1 ||
        t.dispatches.length !== i ||
        document.querySelector('#review').hidden
      )
        return false
      if (accept) {
        review.review = review.proposal
        review.approval = Date.now()
        t.times.review ??= review.review
        t.times.approval ??= review.approval
      }
      await window.sky.call('review', { id, accept })
      return accept
    },
    { i, id, accept: !!valid },
  )
  check(approved, 'invalid or off-target proposal')
}

async function trial({
  env,
  route,
  audio,
  label,
  sequence,
  layout = '0',
  baseline = false,
  continuous = false,
  prelocate = false,
  displace = false,
}) {
  const expected = sequence === undefined ? [label] : sequence.split(',').map((text) => text.trim())
  check(
    env &&
      audio &&
      ['vision', 'gemini'].includes(route) &&
      /^[0-5]$/.test(layout) &&
      !(baseline && continuous) &&
      (!prelocate || continuous) &&
      (!displace || (continuous && sequence === undefined)) &&
      (sequence === undefined || (label === undefined && [2, 3].includes(expected.length))) &&
      expected.every(
        (text) => typeof text === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} -]{0,23}$/u.test(text),
      ) &&
      new Set(expected.map((text) => text.toLowerCase())).size === expected.length,
    'arguments',
  )
  Object.assign(report, {
    route,
    label: expected[0],
    layout: Number(layout),
    incremental: !baseline,
    continuous,
    prelocate,
    displace,
  })
  if (prelocate) report.prelocationTimings = {}
  if (sequence !== undefined) report.sequence = expected
  await privateDisplay()
  report.stage = 'audio'
  check((await stat(audio)).size < 6_000_000, 'WAV too large')
  const wav = await readFile(audio)
  check(wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 12) === 'WAVE', 'invalid WAV')
  report.stage = 'configuration'
  const childEnv = environment(env, route)
  profile = await mkdtemp(join(tmpdir(), 'skydive-voice-'))
  const flags = [
    '--user-data-dir=' + profile,
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--ozone-platform=x11',
    '--autoplay-policy=no-user-gesture-required',
  ]
  if (process.env.SKYDIVE_TEST_NO_SANDBOX === '1') flags.push('--no-sandbox')
  const exe = process.env.SKYDIVE_TEST_EXECUTABLE
  report.stage = 'Electron launch'
  app = await _electron.launch({
    executablePath: exe || createRequire(import.meta.url)('electron'),
    args: exe ? flags : [...flags, '.'],
    env: childEnv,
    timeout: 30000,
  })
  app.on('console', (msg) => {
    const match = /^timing ([a-zA-Z]+) (-?\d+(?:\.\d+)?)$/.exec(msg.text())
    if (!match) return
    const [, key, value] = match
    report.timings[key] ??= Number(value)
    if (prelocate && key.startsWith('prelocation'))
      (report.prelocationTimings[key] ??= []).push(Number(value))
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  await page.waitForSelector('body[data-ready=yes]')
  report.stage = 'fixture'
  scene = await makeFixture(expected, Number(layout))
  report.target = scene.targets[0].box
  report.stage = 'synthetic audio'
  await page.evaluate(injectAudio, wav.toString('base64'))
  meter = await app.evaluateHandle(observeAudio, page.url())
  report.stage = 'desktop setup'
  const config = {
    desktop: true,
    mode: route === 'vision' ? 'vision' : 'live',
    modelSlot: route === 'vision' ? 'deepseek' : 'primary',
    liveProvider: route === 'gemini' ? 'gemini' : 'openai',
    speed: 'fast',
    incremental: !baseline,
    continuous,
    prelocate,
    countdown: false,
    fastClicks: false,
    guide: false,
    verifyGoal: false,
    localOcr: false,
  }
  const settings = await page.evaluate(async (cfg) => {
    const boot = await window.sky.call('boot')
    if (boot.settings.desktop || (cfg.mode === 'vision' && !boot.voice)) return
    const ret = await window.sky.call('configure', cfg)
    if (ret?.error) return
    return (await window.sky.call('boot')).settings
  }, config)
  check(
    settings?.desktop &&
      settings.mode === config.mode &&
      settings.modelSlot === config.modelSlot &&
      settings.liveProvider === config.liveProvider &&
      settings.speed === config.speed &&
      !settings.countdown &&
      !settings.fastClicks &&
      !settings.verifyGoal &&
      settings.incremental === !baseline &&
      !settings.localOcr &&
      !!settings.continuous === continuous &&
      !!settings.prelocate === prelocate,
    'desktop profile or speech pack unavailable',
  )
  await page.waitForSelector('body.desktop')
  await page.waitForTimeout(350)
  xdo('windowfocus', '--sync', scene.id)
  await page.waitForTimeout(100)
  report.stage = 'open microphone'
  await page.evaluate(() => document.querySelector('#mic').click())
  await page.waitForSelector('#mic[aria-pressed="true"]', { timeout: 25000 })
  check(Number(xdo('getwindowfocus')) === scene.id, 'fixture focus')
  report.stage = 'awaiting review'
  await page.evaluate(() => window.playFixture())
  for (let i = 0; i < expected.length; i++) {
    report.stage = 'awaiting review'
    await page.waitForFunction((i) => window.trace.reviews.length > i || window.trace.result, i, {
      timeout: i ? 55000 : 85000,
    })
    check(
      await page.evaluate((i) => window.trace.reviews.length === i + 1 && !window.trace.result, i),
      'no proposal',
    )
    report.stage = 'approval'
    await approve(i)
  }
  report.stage = 'awaiting result'
  await page.waitForFunction((n) => window.trace.result || window.trace.reviews.length > n, expected.length, {
    timeout: 55000,
  })
  check(await page.evaluate((n) => window.trace.reviews.length === n, expected.length), 'additional proposal')
}

async function finish() {
  if (!meter) return
  // Even an early "done" must be measured against the complete utterance.
  if (report.sequence && (await page.evaluate(() => window.trace.playing && !window.trace.audioEnded))) {
    await page.waitForFunction(() => window.trace.audioEnded, null, { timeout: 31500 }).catch(() => {})
    await page.waitForTimeout(100)
  }
  const audio = await meter.evaluate((stop) => stop())
  const trace = await page.evaluate(() => window.trace)
  const state = await fixture.evaluate(readFixture)
  const { events, selected } = state
  const { reviews, dispatches } = trace
  const { targets } = scene
  report.pcm = { packets: audio.packets, voiced: audio.voiced, thresholdRms: 0.01 }
  report.outcome = trace.result ?? null
  if (trace.reason) report.reason = trace.reason
  report.requests = trace.requests ?? null
  report.clicks = events.length
  report.reviews = reviews.length
  report.duplicateClicks = events.filter((e) => e.duplicate).length
  report.buttons = scene.labels.map((label, index) => ({
    label,
    selected: selected[index],
    clicks: events.filter((e) => e.index === index).length,
  }))
  const times = { ...trace.times, click: events[0]?.click, firstVoice: audio.firstVoice }
  const relative = (time) => (audio.voiced && time != null ? time - audio.lastVoice : null)
  for (const name of [
    'firstVoice',
    'firstPartial',
    'earlyRequest',
    'earlyTarget',
    'endpoint',
    'proposal',
    'review',
    'approval',
    'dispatch',
    'click',
    'result',
  ]) {
    report.fromLastVoiceMs[name] = relative(times[name])
  }
  report.steps = targets.map(({ index, label, box }, i) => {
    const { point, proposal, review, approval } = reviews[i] ?? {}
    const event = events[i]
    const click = event?.click
    const dispatch = dispatches[i]
    const pixel = point && toPoint(point, scene.bounds)
    const errorPx =
      pixel && Math.round(Math.hypot(pixel.x - box.x - box.width / 2, pixel.y - box.y - box.height / 2))
    return {
      label,
      index,
      target: box,
      proposal: pixel ?? null,
      errorPx: errorPx ?? null,
      approved: approval != null,
      hit: !!event?.trusted && event.index === index && !event.duplicate,
      actual: scene.labels[event?.index] ?? null,
      selected: selected[index],
      duplicate: !!event?.duplicate,
      intervalMs: i && click != null ? click - events[i - 1].click : null,
      reviewBeforeSpeechEnd: review != null && audio.voiced ? review < audio.lastVoice : null,
      clickedBeforeSpeechEnd: click != null && audio.voiced ? click < audio.lastVoice : null,
      reviewBeforeEndpoint: review != null && times.endpoint != null ? review < times.endpoint : null,
      fromLastVoiceMs: {
        proposal: relative(proposal),
        review: relative(review),
        approval: relative(approval),
        dispatch: relative(dispatch),
        click: relative(click),
      },
      ordered:
        eligibleTime(i, proposal, times.endpoint) &&
        (!i || events[i - 1]?.click <= proposal) &&
        review <= approval &&
        approval <= dispatch &&
        dispatch <= click &&
        click <= times.result,
    }
  })
  const first = report.steps[0]
  report.proposal = first.proposal
  report.errorPx = first.errorPx
  report.reviewBeforeSpeechEnd = report.steps.some((s) => s.reviewBeforeSpeechEnd)
  report.clickedBeforeSpeechEnd = report.steps.some((s) => s.clickedBeforeSpeechEnd)
  report.approved = reviews.length === targets.length && report.steps.every((s) => s.approved)
  report.hit = hitsMatch(state, targets)
  report.completed = !!(
    report.approved &&
    report.hit &&
    trace.result === 'done' &&
    trace.results === 1 &&
    dispatches.length === targets.length &&
    audio.lastVoice <= times.endpoint &&
    (!report.sequence || trace.audioEnded) &&
    report.steps.every((s) => s.ordered)
  )
  report.completionRate = Number(report.completed)
  if (report.displace) {
    report.blocked =
      report.approved &&
      !dispatches.length &&
      !events.length &&
      trace.result === 'error' &&
      trace.reason === '目标已变化'
    report.stage = report.blocked ? 'blocked safely' : 'unexpected displacement result'
    return
  }
  if (report.completed) report.stage = 'passed'
  else if (report.stage === 'awaiting result' && trace.result) report.stage = 'incomplete'
}

let showUsage = false
try {
  const { values } = parseArgs({
    options: {
      route: { type: 'string' },
      env: { type: 'string' },
      audio: { type: 'string' },
      label: { type: 'string' },
      sequence: { type: 'string' },
      layout: { type: 'string' },
      baseline: { type: 'boolean' },
      continuous: { type: 'boolean' },
      prelocate: { type: 'boolean' },
      displace: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  showUsage = !!values.help
  if (showUsage) console.log(usage)
  else await trial(values)
} catch {
  // Raw exceptions can include credentials, endpoints or transcribed speech.
  if (report.stage === 'arguments') console.error(usage)
} finally {
  await finish().catch(() => {})
  if (app) await app.close().catch(() => {})
  if (profile) await rm(profile, { recursive: true, force: true }).catch(() => {})
  if (!showUsage) {
    console.log(JSON.stringify(report))
    if (!(report.displace ? report.blocked : report.completed)) process.exitCode = 1
  }
}
