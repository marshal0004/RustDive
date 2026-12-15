import { createHash } from 'node:crypto'
import { DuplexPreview } from './duplex-preview.mjs'
import { FrameSampler, SpeechTurns } from './duplex.mjs'
import { IncrementalPlan, singleBrainRoute, VoiceOnset } from './incremental.mjs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, dirname } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createSetup } from './setup.mjs'
import { probeConnection } from './probe.mjs'
import { SpeechPool } from './speech-pool.mjs'
import electron from 'electron'
import { viewport } from '../src/viewport.mjs'
import { Session, defaults } from '../src/session.mjs'
import { snapshot, visualEvidence, compareEvidence, inspectTarget } from './capture.mjs'
import { VisualStream } from './visual-stream.mjs'
import { VoiceFlow, supportsFlow } from './voice-flow.mjs'
import { voiceLabel } from './voice-intent.mjs'
import { Control } from './control.mjs'
import { loadConfig, modelMenu, selectModel } from './config.mjs'
import { createOcrReader, resolveLabel } from './ocr.mjs'
import { screenRows, textPlan } from './text-model.mjs'
import { infer } from './vision.mjs'
import { Live } from './realtime.mjs'
import { GeminiLive, groundedLivePlan } from './gemini-live.mjs'
import { indexDeepSeek, planDeepSeek } from './deepseek-vision.mjs'
import { ControlIndex } from './control-index.mjs'
import { planValen } from './valen-decision.mjs'
import { createGoalVerifier, planWithGoalCheck } from './goal-check.mjs'
import { planAnthropic } from './anthropic.mjs'
import { isLoopbackUrl, planChatVision } from './chat-vision.mjs'
import { MAC_SETTINGS_URLS, runDoctor } from './doctor.mjs'
import { modelFiles } from './speech.mjs'
import { startBridge } from './bridge.mjs'

const {
  app,
  BrowserWindow,
  Menu,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  screen,
  shell,
  systemPreferences,
} = electron
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const base = loadConfig(join(root, '.env'))
const goalVerifier = createGoalVerifier(base)
let config = base,
  setup,
  installing = false
const index = join(root, 'ui/index.html')
const winURL = pathToFileURL(index).href
const prefs = (file) => ({
  preload: join(root, 'desktop', file),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  backgroundThrottling: false,
  spellcheck: false,
})
let selecting = null
let win,
  overlay,
  control,
  live,
  bridge,
  geometry,
  shortcut = '',
  voiceShortcut = ''
const speech = new SpeechPool()
const ocr = createOcrReader()
let mic = false,
  opening,
  renewVoice = false,
  localHints,
  onset,
  callId = 0,
  voiceRun = 0
const requests = new Map()
const send = (op, value) => {
  if (win && !win.isDestroyed()) win.webContents.send('event', op, value)
}
function restrict(w) {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.on('will-attach-webview', (e) => e.preventDefault())
}

function request(op, value, signal) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const id = ++callId
    const onAbort = () => finish(null, signal.reason)
    const timer = setTimeout(() => finish(null, Error('界面响应超时')), 12000)
    function finish(result, error) {
      clearTimeout(timer)
      requests.delete(id)
      signal?.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else if (result?.error) reject(Error(result.error))
      else resolve(result)
    }
    requests.set(id, finish)
    signal?.addEventListener('abort', onAbort, { once: true })
    send('request', { op, value, id })
  })
}

async function image(signal, compact = false) {
  if (control) {
    control.assertDisplay()
    if (session.config.mode !== 'live')
      return snapshot(electron, control, win, session.config.region, signal, compact)
    const frame = await request(
      'frame',
      {
        display: control.display.bounds,
        region: session.config.region,
        panel: win.getBounds(),
      },
      signal,
    )
    if (typeof frame !== 'string' || !frame.startsWith('data:image/jpeg;base64,') || frame.length > 4000000) {
      throw Error('屏幕帧无效，已取消操作')
    }
    return frame
  }
  const box = await request('bounds', null, signal)
  const native = await win.webContents.capturePage(box)
  if (native.isEmpty()) throw Error('练习画布还未准备好')
  const photo = native.getSize().width > 900 ? native.resize({ width: 900 }) : native
  return 'data:image/jpeg;base64,' + photo.toJPEG(76).toString('base64')
}

function timing(stage, start) {
  if (process.env.SKYDIVE_TIMINGS === '1')
    console.info('timing', stage, Math.round(performance.now() - start))
}

// Only a digest crosses the observation boundary. Never cache a previous frame as new evidence.
const digest = (value) => createHash('sha256').update(value).digest('hex')
async function observeFrame(task, signal, compact) {
  let after = task.inputAt ?? -Infinity
  const previous = task.history.at(-1)
  const checking = task.priorEvidence && previous?.name === 'click'
  let evidence,
    relevant = !checking
  const frame = await task.observeAfterInput(
    async () => {
      const frame = await recentImage(signal, compact, after)
      after = performance.now()
      // A cleared canvas preview can survive for one compositor frame. Read
      // again only on mismatch. Reuse still requires an exact digest match.
      const draft = !control && currentDraft(task)
      if (draft?.route === 'vision' && draft.job?.target && draft.job.scene !== digest(frame))
        return image(signal, compact)
      return frame
    },
    digest,
    (sample) => {
      if (!checking) return true
      evidence = visualEvidence(electron.nativeImage, sample)
      const change = compareEvidence(task.priorEvidence, evidence, previous)
      relevant = change.relevant
      task.targetUpdated = change.target
      return relevant
    },
  )
  if (checking && !relevant) throw Error('未能确认目标变化，请检查屏幕')
  if (control && task.flow && !task.config.localOcr) {
    const next = evidence || visualEvidence(electron.nativeImage, frame)
    if (!next) throw Error('屏幕帧已过期，请重新下令')
    task.recordEvidence(next)
  }
  return frame
}

const focusToken = () => control && (win.isFocused() ? control.target : control.driver.foreground())
const sampler = new FrameSampler()
let initialFrame
const targets = new ControlIndex({
  focus: focusToken,
  async capture(signal) {
    initialFrame = signal
    try {
      return await image(signal, true)
    } finally {
      if (initialFrame === signal) {
        initialFrame = null
        if (!needsFrame()) send('endCapture')
      }
    }
  },
  describe: (frame) => visualEvidence(electron.nativeImage, frame),
  read: (frame, signal) =>
    session.config.mode === 'live'
      ? live instanceof GeminiLive
        ? live.indexControls(frame, signal)
        : []
      : indexDeepSeek(selectModel(config, 'deepseek'), frame, signal),
  trace(name, value) {
    if (process.env.SKYDIVE_TIMINGS === '1') console.info('timing', name, Math.round(value))
  },
})
const stream = new VisualStream({
  capture: image,
  digest,
  focus: focusToken,
  wants: () =>
    !!(
      control &&
      session.config.continuous &&
      session.state.phase !== 'review' &&
      ((session.controller && session.task?.flow) || (mic && turns.current && !turns.current.committed)) &&
      (session.config.mode !== 'live' || needsFrame())
    ),
})
function recentImage(signal, compact = false, after = -Infinity) {
  return stream.active
    ? stream.read(signal, { after, maxAge: after === -Infinity ? 110 : 360 })
    : image(signal, compact)
}
function startStream(turn) {
  if (control && session.config.continuous) stream.start(turn, !session.config.localOcr)
}
const fingerprint = (value) => digest(JSON.stringify(value))

// Reuse only a first-turn proposal belonging to this very speech activity.
// A typed command, a resumed task and a subsequent observation cannot claim it.
function currentDraft(task, round = 1) {
  const draft = turns.current?.draft
  return task.voice && task.rounds === round && draft?.activity === task.activity ? draft : null
}

async function textScene(signal, task) {
  if (!control) {
    const read = () => request('controls', null, signal)
    const controls = task ? await task.observeAfterInput(read, fingerprint) : await read()
    return { controls, id: fingerprint(controls) }
  }
  const frame = task ? await observeFrame(task, signal, false) : await image(signal)
  const labels = await ocr.scan(frame, signal, config.ocrLang)
  return { labels, id: digest(frame) }
}

function prepareSpeech(turn) {
  const settings = session.config
  if (!settings.incremental) return
  const provider = selectModel(config, settings.modelSlot)
  const route = singleBrainRoute(settings, provider)
  if (!route) return
  const receiver = live
  const memory = session.memory.slice()
  // If another task was just paused, submit() will change the conversation
  // history. Only prelocate in this case, never plan against old history.
  const interrupted = !!session.task
  return new IncrementalPlan({
    route,
    settings,
    timing,
    focus: () => (control ? focusToken() : 'canvas'),
    hint: (text) => receiver?.localHint(text, turn),
    stage: (stage) => send('voiceStage', stage),
    preview: (a) => (control ? mark(a) : send('voicePreview', a)),
    async read(signal, intent) {
      if (settings.prelocate && intent && !intent.desired) {
        const goal = (intent.gesture === 'mark' ? 'Mark ' : 'Click ') + intent.label
        if (targets.hasCandidate(goal)) {
          const frame = await recentImage(signal, true)
          const indexed = targets.matchesFrame(goal, frame)
          if (indexed || route === 'vision') return { indexed, frame, id: digest(frame) }
        }
      }
      if (route === 'gemini' && control && !settings.localOcr) {
        void sendLiveFrame()
        return null
      }
      if (route !== 'vision') return textScene(signal)
      const [frame, controls] = await Promise.all([
        recentImage(signal, settings.speed === 'fast'),
        control ? undefined : request('controls', null, signal),
      ])
      return { frame, id: digest(frame), controls }
    },
    plan(goal, scene, signal, activity) {
      if (interrupted) return null
      const draft = {
        goal,
        config: settings,
        history: [],
        rounds: 1,
        memory,
        activity,
        voice: true,
        controls: scene.controls,
      }
      return route === 'text'
        ? textPlan(provider, draft, scene.labels, signal)
        : planDeepSeek(provider, draft, scene.frame, signal)
    },
  })
}

// A known step is a fresh interpretation of this scene. Coordinates from
// an earlier click cannot be replayed on a new window or a changed display.
async function unitPlan(task, frame, signal) {
  const flow = task.flow
  const unit = flow.units[flow.index]
  if (!unit) return [{ name: 'done', text: '已完成' }]
  if (unit.gesture === 'other') {
    if (process.env.SKYDIVE_TIMINGS === '1') console.info('timing', 'voiceTailStep', flow.index + 1)
    flow.tail = { goal: unit.goal, offset: task.history.length }
    return null
  }
  if (unit.gesture === 'scroll') return flow.issue(unit, [{ name: 'scroll', dy: unit.dy }])
  if (!control) {
    const controls = await request('controls', null, signal)
    const target = controls[unit.target]
    if (!target || (unit.desired && controls.selected === unit.target))
      throw Error('无法确认后续步骤，请重新下令')
    return flow.issue(
      unit,
      [{ name: unit.gesture, x: target.x, y: target.y, width: target.width, height: target.height }],
      controls,
    )
  }
  const step = { ...task, goal: unit.goal, rounds: 1, history: [] }
  const indexed = task.config.prelocate && targets.lookup(unit.goal, frame)
  if (indexed) return flow.issue(unit, [indexed])
  if (flow.index && task.config.prelocate && targets.hasCandidate(unit.goal)) {
    // During a repaint, Chromium may still show the previous review marker.
    // Recheck once against a later frame before paying for another proposal.
    const after = performance.now()
    await new Promise((resolve) => setTimeout(resolve, 105))
    signal.throwIfAborted()
    frame = await observeFrame({ ...task, inputAt: after }, signal, true)
    signal.throwIfAborted()
    const recovered = targets.lookup(unit.goal, frame)
    if (recovered) {
      timing('targetRecovered', after)
      return flow.issue(unit, [recovered])
    }
  }
  let actions
  if (flow.live && task.config.localOcr) {
    const labels = await ocr.scan(frame, signal, config.ocrLang)
    actions = [resolveLabel(unit, labels)]
  } else if (flow.live) {
    if (!flow.ended) throw Error('目标已变化，请重新下令')
    actions = await live.step(step, frame, signal)
  } else actions = await planDeepSeek(selectModel(config, task.config.modelSlot), step, frame, signal)
  signal.throwIfAborted()
  return flow.issue(unit, actions)
}

const host = {
  timing,
  focusToken,
  forget: () => ocr.clear(),
  anchors: () => (control ? null : geometry),
  async locate(command, signal) {
    const labels = await ocr.scan(await image(signal), signal, config.ocrLang)
    return resolveLabel(command, labels)
  },
  async recheck(before, a, signal) {
    mark({ name: 'clearPreview' })
    // Approval may have been open for minutes. Clear the overlay, acquire
    // a fresh frame after approval, and fail closed if the target moved.
    // Do not start a new video stream underneath the approval marker.
    // A cached compositor frame may still contain our own overlay.
    session.update('thinking', '正在核对目标…', { checkingTarget: true })
    for (const ms of [36, 115, 160]) {
      await new Promise((resolve) => setTimeout(resolve, ms))
      signal.throwIfAborted()
      if (session.config.mode === 'live') send('endCapture')
      const frame = await image(signal, true)
      signal.throwIfAborted()
      const current = visualEvidence(electron.nativeImage, frame)
      if (inspectTarget(before, current, a)) return
      if (process.env.SKYDIVE_TIMINGS === '1') {
        const beforeOk = inspectTarget(before, before, a),
          afterOk = inspectTarget(current, current, a)
        console.info('timing', 'targetCheck', Number(beforeOk) * 10 + Number(afterOk))
      }
    }
    throw Error('目标已变化，请重新下令')
  },
  async plan(task, signal) {
    const flow = task.flow
    let feedback
    if (flow) {
      if (flow.issued)
        flow.acknowledge(task.history.at(-1), control ? null : await request('controls', null, signal))
      if (
        !flow.ended &&
        flow.index >= flow.ready &&
        task.priorEvidence &&
        task.history.at(-1)?.name === 'click'
      ) {
        // Verify the click while the user finishes the next clause. A
        // long pause still requires a fresh frame for the next proposal.
        const at = performance.now()
        const [sample] = await Promise.all([observeFrame(task, signal, true), flow.wait(signal)])
        signal.throwIfAborted()
        if (performance.now() - at <= 110) feedback = sample
      } else await flow.wait(signal)
      if (flow.finalText) task.useGoal(flow.finalText)
      if (flow.tail) {
        task = {
          ...task,
          goal: flow.tail.goal,
          history: task.history.slice(flow.tail.offset),
          rounds: task.rounds - flow.tail.offset,
        }
      }
    }
    const started = performance.now()
    const previous =
      !control && task.history.length === 1 && task.history[0].name === 'click' ? currentDraft(task, 2) : null
    const provider = selectModel(config, task.config.modelSlot)
    if (task.config.mode === 'vision' && provider.textOnly) {
      const scene = await textScene(signal, task)
      const { controls, labels } = scene
      signal.throwIfAborted()
      const confirmed = previous?.confirm(task.goal, controls)
      if (confirmed) return confirmed
      const prepared = await currentDraft(task)?.match(task.goal, scene, signal)
      signal.throwIfAborted()
      if (prepared) return prepared
      timing(control ? 'screenAndOcr' : 'controls', started)
      const start = performance.now()
      const plan = (requestSignal) => textPlan(provider, { ...task, controls }, labels, requestSignal)
      let actions
      if (task.config.verifyGoal && goalVerifier) {
        const visibleState = controls
          ? { theme: controls.themeLabel, title: controls.currentTitle, favorite: controls.favorite }
          : labels?.length
            ? { ocrRows: screenRows(labels).map((row) => row.map(([, text]) => text)) }
            : null
        actions = await planWithGoalCheck({ verifier: goalVerifier, task, visibleState, plan, signal })
      } else actions = await plan(signal)
      timing('inference', start)
      return actions
    }
    const frame =
      feedback ?? (await observeFrame(task, signal, task.config.speed === 'fast' && !task.config.localOcr))
    timing('capture', started)
    signal.throwIfAborted()
    // A literal click can be acknowledged locally after actual driver
    // dispatch and a persistent change at that location. Do not infer a
    // higher-level outcome (sent, saved, etc.) from a repaint.
    if (
      flow?.confirmedSingle &&
      task.targetUpdated &&
      task.history.length === 1 &&
      task.history[0].name === 'click' &&
      voiceLabel(task.goal)?.gesture === 'click' &&
      !voiceLabel(task.goal).desired &&
      !task.config.instructions
    ) {
      const started = performance.now()
      await new Promise((resolve) => setTimeout(resolve, 54))
      const stable = await recentImage(signal, true, started + 36)
      signal.throwIfAborted()
      const point = task.history[0]
      const second = visualEvidence(electron.nativeImage, stable)
      if (
        compareEvidence(task.priorEvidence, second, point).target &&
        !compareEvidence(visualEvidence(electron.nativeImage, frame), second, point).target
      ) {
        timing('targetConfirmed', started)
        return [{ name: 'done', text: '已单击，目标区域已更新' }]
      }
    }
    if (
      flow &&
      !flow.tail &&
      (!flow.ended || flow.sequence) &&
      !(flow.live && flow.ended && !flow.finalText)
    ) {
      const actions = await unitPlan(task, frame, signal)
      if (actions) return actions
      task = { ...task, goal: flow.tail.goal, history: [], rounds: 1 }
    }
    if (previous?.expected) {
      const confirmed = previous.confirm(task.goal, await request('controls', null, signal))
      signal.throwIfAborted()
      if (confirmed) return confirmed
    }
    if (task.config.mode === 'live') {
      if (!live?.ready) throw Error('实时连接还未就绪')
      const input = control ? { ...task } : { ...task, controls: geometry }
      if (flow && flow.ended && !flow.finalText) {
        input.rounds = 1
        input.remainingSpeech = (text) => flow.finalize(text)
        input.planSpokenSteps = (text, active) => {
          if (flow.sequence) return unitPlan(task, frame, active)
          const indexed = task.config.prelocate && targets.lookup(text, frame)
          return indexed ? [indexed] : null
        }
      }
      const draft = currentDraft(task)
      // Share the exact final OCR result between matching and click binding.
      let reading
      const readLabels = (still = frame, active = signal) =>
        (reading ??= ocr.scan(still, active, config.ocrLang))
      if (draft && (task.config.localOcr || !control)) {
        input.matchSpokenPlan = async (text, token, matchSignal) => {
          if (token !== turns.current || token?.draft !== draft || !draft.canMatch(text)) return null
          const scene = control
            ? { labels: await readLabels(), id: digest(frame) }
            : await textScene(matchSignal)
          return draft.match(text, scene, matchSignal)
        }
      }
      if (flow?.tail && task.rounds === 1 && task.config.localOcr) input.voice = false
      if (task.config.liveProvider === 'gemini' && task.config.localOcr)
        return groundedLivePlan(live, input, frame, signal, readLabels)
      return flow?.tail && task.rounds === 1
        ? live.propose(input, frame, signal)
        : live.next(input, frame, signal)
    }
    const draft = currentDraft(task)
    if (flow && task.rounds === 1 && task.config.prelocate) {
      const indexed = targets.lookup(task.goal, frame)
      if (indexed) {
        draft?.cancel()
        return indexed.name === 'mark' ? [indexed, { name: 'done', text: '已标注' }] : [indexed]
      }
    }
    if (draft?.route === 'vision') {
      const controls = control ? undefined : await request('controls', null, signal)
      const prepared = await draft.match(task.goal, { id: digest(frame), controls }, signal)
      signal.throwIfAborted()
      if (prepared) return prepared
    }
    const inference = performance.now()
    const plan =
      task.config.modelSlot === 'valen'
        ? planValen
        : task.config.modelSlot === 'anthropic'
          ? planAnthropic
          : task.config.modelSlot === 'chat'
            ? planChatVision
            : task.config.modelSlot === 'deepseek'
              ? planDeepSeek
              : infer
    const actions = await plan(provider, { ...task, controls: control ? undefined : geometry }, frame, signal)
    timing('inference', inference)
    return actions
  },
  async perform(a, cfg, signal, assertFocus) {
    const started = performance.now()
    if (cfg.desktop) {
      if (!control) throw Error('桌面控制已退出')
      mark({ name: 'clearPreview' })
      await control.perform(a, cfg, signal, assertFocus)
      if (stream.active) stream.invalidate()
      timing(a.name, started)
      return
    }
    await request('perform', { action: a, speed: cfg.speed }, signal)
    timing(a.name, started)
  },
  preview(a) {
    if (a.x != null)
      mark({
        name: 'mark',
        x: a.x,
        y: a.y,
        shape: 'circle',
        width: 42,
        height: 60,
        color: 'amber',
        label: '待确认',
        preview: true,
      })
  },
  cancel() {
    session.task?.flow?.cancel()
    const draft = turns.current?.draft
    if (draft && session.task?.activity === draft.activity) draft.cancel()
    sampler.cancel()
    control?.release()
    mark({ name: 'clearPreview' })
    send('cancel')
  },
  exit: closeSession,
}

const session = new Session(host, (state) => {
  if (state.checkingTarget || !['thinking', 'running'].includes(state.phase)) stream.stop()
  else if (session.task?.flow) startStream(turns.current)
  // Growing the panel before the fresh screenshot would invalidate a valid
  // draft by changing the mask. Only the first planning status stays inline.
  const draft = control && state.phase === 'thinking' && session.task && currentDraft(session.task)
  send('state', draft?.route === 'vision' && draft.job?.scene ? { ...state, compactVoice: true } : state)
  if (state.phase === 'review' || (!['thinking', 'running'].includes(state.phase) && !live?.speaking))
    send('endCapture')
})

function mark(a) {
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send('mark', a)
}

// Only opt-in OCR can use a speculative frame. Neither the partial text
// nor its coordinates are sent to a planner or an input driver.
const preview = new DuplexPreview({
  focus: () => (mic && session.config.localOcr && session.state.phase !== 'review' ? focusToken() : null),
  scan: async (signal) => ocr.scan(await image(signal), signal, config.ocrLang),
  mark,
  clear: () => mark({ name: 'clearPreview' }),
})
const turns = new SpeechTurns({
  preview,
  prepare: prepareSpeech,
  createFlow(turn) {
    const settings = session.config
    if (!settings.continuous || !turn.draft) return
    startStream(turn)
    return new VoiceFlow({
      config: settings,
      focus: () => (control ? focusToken() : 'canvas'),
      canLocate: (unit) => {
        const current = stream.peek({ maxAge: 900 })
        return current && targets.matchesFrame(unit.goal, current.frame)
      },
      start(text) {
        if (turn !== turns.current || !mic || turn.committed) return turn.flow.cancel()
        turn.draft.cancel()
        session.submit(text, { voice: true, voiceActivity: turn.draft.activity, flow: turn.flow })
      },
      stop: () => session.stop('指令已更改，请核对已执行的步骤'),
      stage: (value) => send('voiceStage', value),
    })
  },
  incomplete: () => session.stop('指令不完整，请补充'),
  timing,
  takeover: () => {
    sampler.cancel()
    session.takeOver('正在听你的新指令')
  },
  transcript: (text, final) => send('transcript', { text, final }),
  submit: (text) => {
    const draft = turns.current?.draft
    const flow = turns.current?.flow
    const result = session.submit(flow?.finalText || text, {
      voice: true,
      voiceActivity: draft?.activity,
      flow,
    })
    if (draft && session.task?.activity !== draft.activity) draft.cancel()
    return result
  },
  stop: () => session.stop(),
})

function stopMic() {
  targets.clear()
  stream.stop()
  if (session.task?.flow && session.controller) session.stop()
  if (mic && live instanceof GeminiLive) renewVoice = true
  turns.reset()
  sampler.cancel()
  mic = false
  localHints = null
  onset = null
  ++voiceRun
  live?.setMic(false)
  speech.stop()
  send('endMic')
  if (!session.controller) send('endCapture')
}

function closeRealtime() {
  opening?.resolve(false)
  opening = null
  live?.close()
  live = null
  renewVoice = false
  send('liveReady', false)
}

// Physical takeover or a typed command must not be followed by a stale
// speech commit. Stop a local decoder with queued PCM, even before partial #1.
function supersedeSpeech() {
  targets.clear()
  stream.stop()
  turns.reset()
  sampler.cancel()
  if (!live) {
    if (mic) stopMic()
    return
  }
  if (mic && live.cancelUtterance() === true) stopMic()
  if (!session.controller) send('endCapture')
}

function dispose() {
  stopMic()
  speech.close()
  closeRealtime()
  session.forget()
  control?.close()
  control = null
  if (overlay && !overlay.isDestroyed()) overlay.destroy()
  overlay = null
  send('endCapture')
}

function closeSession() {
  if (control) {
    configure({ ...defaults }).catch((e) => send('error', e.message))
  } else {
    dispose()
    session.config = { ...defaults }
    send('configured', session.config)
    win.hide()
  }
}

function fault(reason) {
  stopMic()
  session.stop(reason)
  send('error', reason)
}

async function chooseRegion(language) {
  if (selecting) return
  stopMic()
  session.takeOver()
  const display = screen.getPrimaryDisplay()
  const picker = (selecting = new BrowserWindow({
    ...display.bounds,
    frame: false,
    transparent: true,
    hasShadow: false,
    show: false,
    resizable: false,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    webPreferences: prefs('picker.cjs'),
  }))
  restrict(picker)
  picker.setAlwaysOnTop(true, 'screen-saver')
  const lang = language === 'zh' ? 'zh' : 'en'
  const result = Promise.withResolvers()
  function onSelect(event, region) {
    if (event.sender !== picker.webContents || event.senderFrame !== picker.webContents.mainFrame) return
    if (region && screen.getPrimaryDisplay().id === display.id) {
      try {
        viewport(display.bounds, region)
        result.resolve({
          ...region,
          displayId: display.id,
          scale: display.scaleFactor,
          screenWidth: display.bounds.width,
          screenHeight: display.bounds.height,
        })
      } catch {
        result.resolve(null)
      }
    }
    picker.destroy()
  }
  ipcMain.on('selection', onSelect)
  picker.once('closed', () => {
    ipcMain.off('selection', onSelect)
    selecting = null
    result.resolve(null)
    if (!win.isDestroyed()) win.show()
  })
  picker.webContents.on('render-process-gone', () => picker.destroy())
  try {
    await picker.loadFile(join(root, 'ui/select.html'), { query: { lang } })
    if (!picker.isDestroyed()) {
      win.hide()
      picker.show()
      picker.focus()
    }
    return await result.promise
  } finally {
    if (!picker.isDestroyed()) picker.destroy()
  }
}

function makePanel() {
  const { bounds, workArea } = screen.getPrimaryDisplay()
  const width = Math.min(510, workArea.width)
  win.setMinimumSize(300, 60)
  win.setResizable(false)
  win.setAlwaysOnTop(true, 'floating')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setBounds({
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + 14,
    width,
    height: 144,
  })
  overlay = new BrowserWindow({
    ...control.area,
    frame: false,
    transparent: true,
    focusable: false,
    hasShadow: false,
    skipTaskbar: true,
    show: false,
    enableLargerThanScreen: true,
    webPreferences: prefs('overlay.cjs'),
  })
  restrict(overlay)
  overlay.setIgnoreMouseEvents(true, { forward: true })
  overlay.setAlwaysOnTop(true, 'pop-up-menu')
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  overlay.loadFile(join(root, 'ui/overlay.html')).then(() => overlay?.showInactive())
}

function makeStudio() {
  const area = screen.getPrimaryDisplay().workArea
  const width = Math.min(1120, area.width)
  const height = Math.min(820, area.height)
  win.setAlwaysOnTop(false)
  win.setVisibleOnAllWorkspaces(false)
  win.setResizable(true)
  win.setMinimumSize(Math.min(680, width), Math.min(620, height))
  win.setBounds({
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  })
}

function connectRealtime(provider, settings = session.config) {
  const started = performance.now()
  const Backend = provider === 'gemini' ? GeminiLive : Live
  const connection = Promise.withResolvers()
  const instance = new Backend(
    { ...config, speed: settings.speed, incremental: settings.incremental, continuous: settings.continuous },
    {
      ready: () => {
        if (live !== instance) return
        timing('liveReady', started)
        connection.resolve(true)
        send('liveReady', true)
      },
      uploadEnd: (quietMs) => {
        if (process.env.SKYDIVE_TIMINGS === '1') console.info('timing', 'uploadQuiet', quietMs)
      },
      bargeIn: () => {
        if (live !== instance || !mic) return
        const turn = turns.begin(localHints)
        queueMicrotask(() => {
          if (live === instance && mic && turn === turns.current) void sendLiveFrame()
        })
        return turn
      },
      partial: (text, turn, source) => {
        if (live === instance && mic) turns.partial(text, turn, false, source)
      },
      revision: (text, turn) => {
        if (live === instance && mic && turn === turns.current) turn.flow?.revisionAfterEndpoint(text)
      },
      renew: () => {
        if (live === instance && mic) stopMic()
      },
      voice: (turn) => {
        if (live === instance && mic) turns.finish(turn, 'Act on the most recent spoken request.')
      },
      cancel: (turn, reason) => {
        if (live !== instance || turn !== turns.current) return
        sampler.cancel()
        turns.cancel(turn)
        if (reason === 'repeat') session.stop('语音指令已变更，请重新下令')
        if (!session.controller) send('endCapture')
      },
      error: (message) => {
        if (instance !== live) return
        closeRealtime()
        fault(message)
      },
    },
  )
  opening = connection
  live = instance
}

async function configure(options, notify = true) {
  if (!['local', 'vision', 'live'].includes(options.mode)) throw Error('未知的后端')
  const modelSlot = options.mode === 'vision' ? (options.modelSlot ?? 'primary') : 'primary'
  if (
    options.mode === 'vision' &&
    !['deepseek', 'valen', 'anthropic', 'chat'].includes(modelSlot) &&
    !selectModel(config, modelSlot).token
  )
    throw Error('所选模型未配置，请检查设置')
  if (modelSlot === 'deepseek' && !config.deepseekKey) throw Error('未配置 DeepSeek 视觉模型密钥')
  if (modelSlot === 'anthropic' && !config.anthropicKey) throw Error('未配置 Anthropic API 密钥')
  if (modelSlot === 'chat' && (!config.chatUrl || (!config.chatKey && !isLoopbackUrl(config.chatUrl))))
    throw Error('所选模型未配置，请检查设置')
  if (modelSlot === 'valen' && !config.valenUrl) throw Error('未配置 Valen-Decision 接口地址')
  const liveProvider = options.mode === 'live' ? (options.liveProvider ?? 'openai') : 'openai'
  if (options.mode === 'live') {
    if (!['gemini', 'openai'].includes(liveProvider)) throw Error('未知的后端')
    if (liveProvider === 'gemini' && !config.geminiKey) throw Error('Gemini Live 需要 GEMINI_API_KEY')
    if (liveProvider === 'openai' && !config.realtimeKey) throw Error('实时模式需要 OpenAI 密钥')
  }
  const region = options.desktop === true ? (options.region ?? null) : null
  if (region) {
    const d = screen.getPrimaryDisplay()
    if (
      d.id !== region.displayId ||
      d.scaleFactor !== region.scale ||
      d.bounds.width !== region.screenWidth ||
      d.bounds.height !== region.screenHeight
    )
      throw Error('请重新框选屏幕区域')
    viewport(d.bounds, region)
  }
  const wasDesktop = !!control
  dispose()
  const textOnly = options.mode === 'vision' && selectModel(config, modelSlot).textOnly
  const settings = {
    region,
    quick: options.quick !== false,
    localOcr:
      options.desktop === true &&
      (((options.mode === 'local' || liveProvider === 'gemini') && options.localOcr === true) || textOnly),
    verifyGoal: options.verifyGoal === true && !!goalVerifier && textOnly && !options.guide,
    mode: options.mode,
    modelSlot,
    liveProvider,
    desktop: options.desktop === true,
    speed: ['slow', 'normal', 'fast'].includes(options.speed) ? options.speed : 'normal',
    instructions: String(options.instructions ?? '').slice(0, 1200),
    guide: !!options.guide,
    fastClicks: liveProvider !== 'gemini' && options.fastClicks === true && options.desktop === true,
    countdown: liveProvider !== 'gemini' && options.countdown !== false,
  }
  settings.incremental = !!singleBrainRoute(
    { ...settings, incremental: options.incremental === true },
    { textOnly },
  )
  settings.continuous = options.continuous === true && !!supportsFlow(settings)
  settings.prelocate =
    options.prelocate === true &&
    settings.continuous &&
    settings.desktop &&
    !settings.guide &&
    !settings.localOcr
  if (settings.continuous) settings.fastClicks = settings.countdown = false
  try {
    if (settings.desktop) {
      control = new Control(electron, win, {
        region,
        overlay: mark,
        locate: host.locate,
        escape: () => {
          if (!selecting) {
            stopMic()
            session.escape()
          }
        },
        user: ({ onPanel, changedFocus }) => {
          if (
            session.state.phase !== 'review' ||
            changedFocus ||
            (session.state.countdownMs > 0 && !onPanel)
          ) {
            if (!onPanel && (changedFocus || (turns.current && !turns.current.committed))) supersedeSpeech()
            session.takeOver()
          }
        },
        fault: (reason) => {
          closeSession()
          send('error', reason)
        },
      })
      makePanel()
    } else if (wasDesktop) makeStudio()
    if (settings.mode === 'live') connectRealtime(settings.liveProvider, settings)
    session.config = settings
  } catch (e) {
    dispose()
    makeStudio()
    session.config = { ...defaults }
    send('configured', session.config)
    throw e
  }
  if (notify) send('configured', settings)
  session.update('idle', '')
}

async function startMic(inStudio = false) {
  if (inStudio && (session.config.mode !== 'local' || control || session.config.guide || session.controller))
    throw Error('请先回到本地练习画布')
  const run = ++voiceRun
  if (process.platform === 'darwin' && !(await systemPreferences.askForMediaAccess('microphone'))) {
    throw Error('麦克风权限未开启')
  }
  if (run !== voiceRun) return
  if (session.config.mode === 'live') {
    // Gemini transcripts do not always have a turn ID. Never reuse a muted
    // stream for new audio. Keep the prewarmed connection on first unmute.
    if (!live || renewVoice) {
      session.takeOver()
      closeRealtime()
      connectRealtime(session.config.liveProvider)
    }
    if (!live.ready && !(await opening.promise)) return
    if (run !== voiceRun || !live?.ready) return
    if (
      live instanceof GeminiLive &&
      (session.config.localOcr || session.config.incremental) &&
      modelFiles(config.voicePath)
    ) {
      // Start loading while the renderer opens the microphone. The
      // optional decoder must never delay connection or the Gemini stream.
      speech.start({ path: config.voicePath, speed: session.config.speed, onText() {} })
      speech.stop()
      localHints = {
        start: (onText) => speech.start({ path: config.voicePath, speed: session.config.speed, onText }),
        stop: () => speech.stop(),
      }
    }
    live.setMic(true)
  } else {
    if (!modelFiles(config.voicePath)) throw Error('运行 npm run voice:install 安装中英语音包')
    const started = performance.now()
    if (session.config.incremental) onset = new VoiceOnset()
    speech.start({
      path: config.voicePath,
      speed: session.config.speed,
      lookahead:
        session.config.modelSlot === 'deepseek' &&
        (session.config.continuous ? 'continuous' : session.config.incremental),
      onError() {
        if (run === voiceRun) fault('语音模型启动失败，请检查模型文件')
      },
      onReady() {
        if (run !== voiceRun || !mic) return
        timing('speechReady', started)
        send('voiceReady')
      },
      onText(text, final) {
        if (run !== voiceRun || !mic) return
        if (inStudio) {
          send('studioTranscript', { text, final })
          return
        }
        turns.local(text, final)
      },
    })
  }
  if (run !== voiceRun) return
  mic = true
  if (session.config.prelocate && !inStudio && !session.controller) void targets.warm()
  return live?.sampleRate ?? (live ? 24000 : 16000)
}

function needsFrame() {
  return (
    session.config.mode === 'live' &&
    !!live?.ready &&
    session.state.phase !== 'review' &&
    (!!session.controller ||
      (mic && (live.speaking || (session.config.prelocate && initialFrame && !initialFrame.aborted))))
  )
}
function permissionHandlers() {
  const profile = win.webContents.session
  profile.setPermissionCheckHandler(
    (wc, permission) =>
      wc === win.webContents &&
      ((permission === 'media' && mic) || (permission === 'display-capture' && !!control)),
  )
  profile.setPermissionRequestHandler((wc, permission, callback, details) => {
    const audio = permission === 'media' && mic && details.mediaTypes?.every((t) => t === 'audio')
    const video =
      permission === 'display-capture' &&
      control &&
      needsFrame() &&
      details.mediaTypes?.every((t) => t === 'video')
    callback(wc === win.webContents && !!(audio || video))
  })
  profile.setDisplayMediaRequestHandler(async (req, cb) => {
    const active = control
    if (!active || req.frame !== win.webContents.mainFrame || !needsFrame()) return cb({})
    try {
      const list = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 0, height: 0 },
      })
      const source =
        list.find((s) => s.display_id === String(active.display.id)) ||
        (list.length === 1 && screen.getAllDisplays().length === 1 ? list[0] : null)
      cb(source && active === control && needsFrame() ? { video: source } : {})
    } catch {
      cb({})
    }
  })
}

function capabilities() {
  return {
    connection: setup.status(),
    canInstallVoice: !config.voicePath,
    mode: session.config.mode,
    settings: session.config,
    ...modelMenu(config),
    goalVerifier: goalVerifier ? { name: goalVerifier.name, endpoint: goalVerifier.endpoint } : null,
    live: !!config.realtimeKey,
    voice: !!modelFiles(config.voicePath),
    hotkey: shortcut,
    voiceHotkey: voiceShortcut,
    platform: process.platform,
  }
}

function register() {
  let probing = false
  const valid = (e) =>
    !win.isDestroyed() &&
    e.sender === win.webContents &&
    e.senderFrame === win.webContents.mainFrame &&
    e.senderFrame.url === winURL
  ipcMain.on('reply', (e, id, value) => {
    if (valid(e)) requests.get(id)?.(value)
  })
  ipcMain.on('pcm', (e, chunk) => {
    if (!valid(e) || !mic || !(chunk instanceof Float32Array) || chunk.length > 2400) return
    if (live) {
      live.audio(chunk)
      if (turns.current?.hints) speech.push(chunk)
    } else {
      if (
        onset?.push(chunk) &&
        session.controller &&
        !(session.task?.flow?.started && !session.task.flow.ended)
      )
        session.takeOver('正在听你的新指令')
      speech.push(chunk)
    }
  })
  ipcMain.handle('control', async (e, op, data) => {
    if (!valid(e)) return
    try {
      switch (op) {
        case 'boot':
          return capabilities()
        case 'doctor':
          return await runDoctor({ systemPreferences, config })
        case 'openSettings':
          if (
            process.platform === 'darwin' &&
            typeof data === 'string' &&
            Object.values(MAC_SETTINGS_URLS).includes(data)
          ) {
            await shell.openExternal(data)
          }
          break
        case 'reloadLanguage':
          if (control || selecting) return
          dispose()
          session.config = { ...defaults }
          // The renderer cannot navigate. Reload only the existing packaged window.
          win.webContents.reload()
          break
        case 'testConnection':
          if (control || selecting) throw Error('请先退出桌面控制')
          if (probing) return 'busy'
          probing = true
          try {
            return await probeConnection(data)
          } finally {
            probing = false
          }
        case 'saveConnection':
        case 'unlockConnection':
        case 'clearConnection':
          if (control || selecting) throw Error('请先退出桌面控制')
          if (op === 'saveConnection') setup.save(data)
          else if (op === 'unlockConnection') setup.unlock()
          else setup.clear()
          config = setup.config
          await configure({ ...defaults }, false)
          return capabilities()
        case 'installVoice':
          if (control || selecting || installing || config.voicePath) throw Error('请检查语音包路径')
          if (!modelFiles()) {
            installing = true
            try {
              await promisify(execFile)(process.execPath, [join(root, 'tools', 'voice-install.mjs')], {
                env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
                windowsHide: true,
                timeout: 900000,
                maxBuffer: 4 * 1024 * 1024,
              })
              if (!modelFiles()) throw Error()
            } catch {
              throw Error('下载失败，请检查网络、curl 和 tar 后重试')
            } finally {
              installing = false
            }
          }
          return capabilities()
        case 'panelBounds':
          return control && needsFrame() ? win.getBounds() : null
        case 'selectRegion':
          return await chooseRegion(data)
        case 'layout':
          if (control && Number.isFinite(data)) {
            const area = screen.getPrimaryDisplay().workArea
            const bounds = win.getBounds()
            const height = Math.min(area.height, Math.max(82, Math.ceil(data)))
            if (height !== bounds.height)
              win.setBounds({
                ...bounds,
                height,
                y: Math.min(bounds.y, area.y + area.height - height),
              })
          }
          break
        case 'anchors':
          geometry = data
          break
        case 'configure':
          await configure(data)
          break
        case 'submit':
          if (typeof data === 'string') {
            supersedeSpeech()
            session.submit(data)
          }
          break
        case 'erase':
          mark({ name: 'clear' })
          break
        case 'stop':
          stopMic()
          session.stop()
          mark({ name: 'clear' })
          break
        case 'escape':
          // Desktop Escape is handled independently by the hardware poll.
          if (!control) {
            stopMic()
            session.escape()
          }
          break
        case 'exit':
          closeSession()
          break
        case 'mic':
          if (data === true || data === 'studio') return await startMic(data === 'studio')
          stopMic()
          break
        case 'review':
          session.review(data.id, data.accept === true)
          break
        case 'pause':
          supersedeSpeech()
          session.takeOver()
          break
        case 'resume':
          supersedeSpeech()
          session.resume()
          break
        case 'fault':
          fault(String(data).slice(0, 180))
          break
        case 'reset':
          stopMic()
          session.forget()
          if (live) {
            closeRealtime()
            connectRealtime(session.config.liveProvider)
          }
          break
        case 'quit':
          app.quit()
          break
        case 'minimize':
          if (!control) win.minimize()
          break
        case 'maximize':
          if (!control) win.isMaximized() ? win.unmaximize() : win.maximize()
          break
      }
    } catch (e) {
      return { error: e.message }
    }
  })
}

// Only capture during active speech or an active task. Drop late frames on pause or review.
const frames = setInterval(sendLiveFrame, 850)
function sendLiveFrame() {
  const receiver = live
  return sampler.sample({
    focus: focusToken,
    wants: () =>
      live === receiver &&
      !preview.current?.shown &&
      !turns.current?.draft?.shown &&
      needsFrame() &&
      receiver.wantsFrame(),
    capture: (signal) => recentImage(signal),
    deliver: (frame) => receiver.frame(frame),
    fault: () => fault('实时画面不可用'),
  })
}

app.whenReady().then(async () => {
  setup = createSetup({
    safeStorage: electron.safeStorage,
    directory: app.getPath('userData'),
    base,
  })
  config = setup.config
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
      : null,
  )
  win = new BrowserWindow({
    icon: join(root, 'assets/icon.png'),
    width: 1120,
    height: 820,
    frame: false,
    transparent: true,
    show: false,
    hasShadow: false,
    webPreferences: prefs('preload.cjs'),
  })
  restrict(win)
  makeStudio()
  permissionHandlers()
  register()
  for (const key of ['Control+Space', 'Control+Shift+Space']) {
    if (
      globalShortcut.register(key, () => {
        if (win.isVisible()) {
          closeSession()
          win.hide()
        } else {
          win.show()
          win.focus()
        }
      })
    ) {
      shortcut = key
      break
    }
  }
  for (const key of ['Alt+Space', 'Alt+Shift+Space']) {
    if (
      globalShortcut.register(key, () => {
        if (!win || win.isDestroyed() || selecting) return
        if (!win.isVisible()) win.show()
        win.focus()
        send('voiceToggle')
      })
    ) {
      voiceShortcut = key
      break
    }
  }
  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && (input.meta || input.control) && input.key.toLowerCase() === 'q')
      app.quit()
  })
  win.webContents.on('render-process-gone', () => app.quit())
  win.on('close', () => {
    selecting?.destroy()
    dispose()
  })
  app.on('activate', () => win.show())
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, () => {
      selecting?.destroy()
      if (control) closeSession()
    })
  }
  electron.powerMonitor.on('suspend', () => {
    if (control) closeSession()
    else {
      session.stop()
      stopMic()
    }
  })
  await win.loadFile(index)
  win.show()
  if (process.env.SKYDIVE_MCP_PORT && process.env.SKYDIVE_MCP_TOKEN?.trim()) {
    try {
      bridge = await startBridge({
        port: Number(process.env.SKYDIVE_MCP_PORT),
        token: process.env.SKYDIVE_MCP_TOKEN,
        status: () => ({ desktop: !!control, guide: session.config.guide, phase: session.state.phase }),
        observe: (signal) => {
          if (!control) throw Error('请先开启桌面控制或桌面标注')
          return snapshot(electron, control, win, session.config.region, signal)
        },
        annotate: (a) => {
          if (!control || !overlay || overlay.isDestroyed()) throw Error('请先开启桌面控制或桌面标注')
          mark(a)
        },
        act: (actions, goal) => {
          if (!control) throw Error('请先开启桌面控制或桌面标注')
          supersedeSpeech()
          session.submitActions(actions, goal)
          return session.state
        },
        submit: (command) => {
          if (!control) throw Error('请先开启桌面控制或桌面标注')
          supersedeSpeech()
          session.submitLocalCommand(command)
          return session.state
        },
        stop: ({ clear }) => {
          stopMic()
          session.stop()
          if (clear) mark({ name: 'clear' })
        },
      })
    } catch (e) {
      console.error('[open-skydive] MCP bridge failed to start:', e?.message || e)
    }
  }
})
app.on('window-all-closed', () => app.quit())
app.on('will-quit', () => {
  clearInterval(frames)
  bridge?.close()
  globalShortcut.unregisterAll()
})
