import { EventEmitter } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { GeminiLive, groundedLivePlan } from '../desktop/gemini-live.mjs'
import { SpeechTurns } from '../desktop/duplex.mjs'
import { ocrTarget } from '../src/actions.mjs'
import { Activity } from '../src/activity.mjs'
import { Session } from '../src/session.mjs'

const image = 'data:image/jpeg;base64,/9j/2Q=='
const goal = 'Circle the Save button.'
const config = { guide: true }
const done = [{ name: 'done', text: 'OK' }]
const silence = new Float32Array(800)
const voice = new Float32Array(800).fill(0.5)
function call(turn, actions = done, name = 'submit_plan') {
  return { toolCall: { functionCalls: [{ id: 'a', name, args: { turn, actions } }] } }
}

class Fake extends EventEmitter {
  sent = []
  readyState = 1
  bufferedAmount = 0
  constructor(url, options) {
    super()
    this.url = new URL(url)
    this.options = options
  }
  send(raw) {
    this.sent.push(JSON.parse(raw))
  }
  close() {
    this.readyState = 3
    this.emit('close')
  }
  receive(event) {
    this.emit('message', Buffer.from(JSON.stringify(event)))
  }
}

function connect(t, extra = {}, handlers = {}) {
  const events = []
  const live = new GeminiLive(
    { geminiKey: 'mock-key', realtime: 'wss://untrusted.example', ...extra },
    {
      ready: () => events.push('ready'),
      voice: () => events.push('voice'),
      bargeIn: () => events.push('barge'),
      error: (message) => events.push(message),
      ...handlers,
    },
    Fake,
  )
  t.after(() => live.close())
  const { socket } = live
  socket.emit('open')
  socket.receive({ setupComplete: {} })
  return { live, socket, events, sent: socket.sent }
}

test('Gemini connects only to Google, with a dedicated key and one proposal tool', (t) => {
  assert.throws(() => new GeminiLive({ realtimeKey: 'other-key' }, {}, Fake), /GEMINI_API_KEY/)
  const { live, socket, events, sent } = connect(t)
  assert.equal(socket.url.origin, 'wss://generativelanguage.googleapis.com')
  assert.equal(socket.url.search, '')
  assert.equal(socket.options.followRedirects, false)
  assert.deepEqual(socket.options.headers, { 'x-goog-api-key': 'mock-key' })
  assert.equal(sent[0].setup.model, 'models/gemini-4-live')
  assert.equal(sent[0].setup.generationConfig.thinkingConfig.thinkingLevel, 'MINIMAL')
  assert.equal(sent[0].setup.tools[0].functionDeclarations[0].name, 'submit_plan')
  assert.equal(sent[0].setup.realtimeInputConfig.automaticActivityDetection.disabled, true)
  assert.deepEqual(events, ['ready'])
  live.frame(image)
  live.audio(voice)
  assert.equal(sent.length, 1)
  assert.equal(live.sampleRate, 16000)
  assert.throws(() => live.next({ goal, config }, 'https://example.org/', new AbortController().signal))
})

test('Gemini sends 16 kHz LE audio, cuts over locally, bounds idle audio and throttles video', (t) => {
  const { live, events, sent, socket } = connect(t)
  live.setMic(true)
  for (let i = 0; i < 20; i++) live.audio(silence)
  assert.equal(sent.length, 1)
  live.audio(voice)
  assert.equal(live.speaking, true)
  assert.deepEqual(events, ['ready', 'barge'])
  assert.deepEqual(sent[1], { realtimeInput: { activityStart: {} } })
  const first = sent[2].realtimeInput.audio
  assert.equal(first.mimeType, 'audio/pcm;rate=16000')
  const bytes = Buffer.from(first.data, 'base64')
  assert.equal(bytes.length, 6400 + 1600)
  assert.equal(bytes.readInt16LE(6400), 16384)
  socket.bufferedAmount = 610000
  live.frame(image)
  socket.bufferedAmount = 0
  live.frame(image)
  live.frame(image)
  live.frame('data:image/jpeg;base64,/9j/2QAA')
  assert.equal(sent.filter((m) => m.realtimeInput?.video).length, 1)
  live.audio(voice)
  for (let i = 0; i < 9; i++) live.audio(silence)
  assert.equal(live.speaking, true)
  live.audio(silence)
  assert.equal(live.speaking, false)
  assert.deepEqual(events, ['ready', 'barge', 'voice'])
  assert.deepEqual(sent.at(-1), { realtimeInput: { activityEnd: {} } })
  live.audio(voice)
  live.setMic(false)
  const n = sent.length
  live.audio(voice)
  live.frame(image)
  assert.equal(sent.length, n)
  assert.deepEqual(events, ['ready', 'barge', 'voice', 'barge'])
})

test('Gemini ignores unbound and superseded tool calls including after local abort', async (t) => {
  const { live, sent, socket } = connect(t)
  const abort = new AbortController()
  const first = live.next({ goal, config }, image, abort.signal)
  const parts = sent.at(-1).clientContent.turns[0].parts
  assert.equal(parts[0].inlineData.mimeType, 'image/jpeg')
  const old = JSON.parse(parts[1].text)
  assert.equal(old.currentRequest, goal)
  assert.match(old.mode, /Guide/)
  abort.abort()
  await assert.rejects(first, { name: 'AbortError' })
  const activity = new Activity()
  const second = live.next({ goal, config, activity }, image, new AbortController().signal)
  const { turn } = JSON.parse(sent.at(-1).clientContent.turns[0].parts[1].text)
  assert.notEqual(turn, old.turn)
  socket.receive(call(old.turn))
  assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
  socket.receive({
    serverContent: {
      modelTurn: { parts: [{ text: JSON.stringify({ actions: done }) }] },
      turnComplete: true,
    },
  })
  assert.equal(live.pending.id, turn)
  socket.receive({ ...call(turn), usageMetadata: { promptTokenCount: 35, responseTokenCount: 4 } })
  assert.deepEqual(await second, done)
  assert.deepEqual(activity.report().tokens, { input: 35, output: 4, total: 39 })
  assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'proposed_only')
  socket.receive(call(turn))
  assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
})

test('Gemini does not bypass guide rules, coordinate bounds, tool allowlist, or single-call contract', async (t) => {
  const { live, socket, sent } = connect(t)
  for (const event of [
    (id) => call(id, [{ name: 'click', x: 3, y: 4 }]),
    (id) => call(id, [{ name: 'mark', x: -1, y: 4 }]),
    (id) => call(id, done, 'wrong_name'),
    (id) => ({
      toolCall: { functionCalls: [...call(id).toolCall.functionCalls, ...call(id).toolCall.functionCalls] },
    }),
  ]) {
    const next = live.next({ goal, config }, image, new AbortController().signal)
    socket.receive(event(live.pending.id))
    await assert.rejects(next)
    assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
  }
})

test('Gemini redacts protocol and connection errors, rejects pending requests and stops audio', async (t) => {
  const { live, socket, events } = connect(t)
  const next = live.next({ goal, config }, image, new AbortController().signal)
  socket.receive({ error: { message: 'mock-key' } })
  await assert.rejects(next, /未接受/)
  socket.emit('error', Error('mock-key'))
  assert.equal(live.ready, false)
  assert.equal(live.pending, null)
  assert.equal(socket.readyState, 3)
  assert.equal(events.length, 2)
  assert.doesNotMatch(events.join(' '), /mock-key/)
  const second = connect(t)
  second.live.setMic(true)
  second.socket.bufferedAmount = 2000000
  second.live.audio(voice)
  assert.equal(second.live.closed, true)
  assert.equal(second.live.listening, false)
})

test('speech uses finalized words, and never plans on interim words or a cancelled utterance', async (t) => {
  const { live, sent, socket } = connect(t)
  const talk = () => {
    live.setMic(true)
    live.audio(voice)
    live.audio(voice)
    for (let i = 0; i < 10; i++) live.audio(silence)
  }
  talk()
  const spoken = { voice: true, rounds: 1, goal, config }
  const pending = live.next(spoken, image, new AbortController().signal)
  socket.receive({ serverContent: { interimInputTranscription: { text: 'click' } } })
  assert.equal(live.pending, undefined)
  socket.receive({ serverContent: { inputTranscription: { text: 'Circle Save' } } })
  await new Promise((resolve) => setTimeout(resolve, 155))
  const payload = JSON.parse(sent.at(-1).clientContent.turns[0].parts[1].text)
  assert.equal(payload.currentRequest, 'Circle Save')
  socket.receive(call(payload.turn))
  await pending
  talk()
  socket.receive({ serverContent: { inputTranscription: { text: 'Click Save, never mind' } } })
  const denied = await live.next(spoken, image, new AbortController().signal)
  assert.equal(denied[0].name, 'done')
  assert.equal(sent.filter((e) => e.clientContent).length, 1)
  talk()
  const c = new AbortController()
  const cancelled = live.next(spoken, image, c.signal)
  c.abort()
  await assert.rejects(cancelled, { name: 'AbortError' })
})

test('Gemini OCR starts in parallel and only exact unique text can supply the click position', async (t) => {
  const { live, socket } = connect(t)
  const s = new AbortController().signal
  const task = { goal, config: { localOcr: true } }
  const box = { x: 145, y: 878, text: 'Save', width: 20, height: 30 }
  for (const boxes of [[box], [], [box, box]]) {
    let read = false
    const pending = groundedLivePlan(live, task, image, s, async (frame) => {
      read = true
      assert.equal(frame, image)
      return boxes
    })
    assert(read)
    socket.receive(call(live.pending.id, [{ name: 'click', label: 'Save', x: 400, y: 888 }]))
    if (boxes.length !== 1) await assert.rejects(pending, /未找到|多个/)
    else {
      const [result] = await pending
      assert.equal(result[ocrTarget], 'Save')
      assert.deepEqual([result.x, result.y], [145, 878])
    }
  }
})

test('fast Live ends a sustained request at 400 ms of quiet with 20 ms packets', (t) => {
  const { live, events } = connect(t, { speed: 'fast' })
  const sound = new Float32Array(320).fill(0.4),
    quiet = new Float32Array(320)
  live.setMic(true)
  for (let i = 0; i < 6; i++) live.audio(sound)
  for (let i = 0; i < 19; i++) live.audio(quiet)
  assert.equal(live.speaking, true)
  assert.deepEqual(events, ['ready', 'barge'])
  live.audio(quiet)
  assert.equal(live.speaking, false)
  assert.deepEqual(events, ['ready', 'barge', 'voice'])
})

function duplex(t, speed = 'fast', incremental = false) {
  const log = []
  const { live, socket, sent } = connect(
    t,
    { speed, incremental },
    {
      bargeIn() {
        const token = Symbol()
        log.push(['start', token])
        return token
      },
      partial: (text, token) => log.push(['preview', token, text]),
      voice: (token) => log.push(['voice', token]),
      cancel: (token) => log.push(['cancel', token]),
    },
  )
  live.setMic(true)
  return {
    live,
    sent,
    log,
    interim: (text) => socket.receive({ serverContent: { interimInputTranscription: { text } } }),
    final: (text) => socket.receive({ serverContent: { inputTranscription: { text } } }),
    feed(ms, value = 0) {
      for (let n = 0; n < ms; n += 20) live.audio(new Float32Array(320).fill(value))
    },
  }
}

test('Fast incremental overlaps Gemini transcription with quiet time, without advancing authorization', (t) => {
  for (const [source, end] of [
    ['local', 220],
    ['interim', 220],
    ['final', 220],
    ['none', 300],
  ]) {
    const { live, log, feed, sent, interim, final } = duplex(t, 'fast', true)
    feed(560, 0.25)
    const token = log[0][1]
    if (source === 'local') live.localHint('点击保存', token)
    if (source === 'interim') interim('Click Sunset')
    if (source === 'final') final('Click Morning slot.')
    feed(end - 20)
    assert(!sent.some((m) => m.realtimeInput?.activityEnd))
    feed(20)
    assert(sent.at(-1).realtimeInput.activityEnd)
    assert(live.speaking)
    assert(!live.wantsFrame())
    const count = sent.length
    feed(380 - end)
    assert(!log.some(([event]) => event === 'voice'))
    feed(20)
    assert.deepEqual(log.at(-1), ['voice', token])
    assert.equal(sent.length, count)
    assert(!sent.some((m) => m.clientContent))
  }
})

test('early Gemini activityEnd excludes long, interrupted, ambiguous and incomplete speech and other modes', (t) => {
  for (const [kind, end] of [
    ['long', 400],
    ['pause', 400],
    ['brief', 400],
    ['unknown', 400],
    ['stale', 400],
    ['incomplete', 800],
    ['ordinary', 400],
    ['normal', 500],
  ]) {
    const { feed, interim, sent, log } = duplex(t, kind === 'normal' ? 'normal' : 'fast', kind !== 'ordinary')
    feed(kind === 'long' ? 2200 : kind === 'brief' ? 120 : 420, 0.25)
    if (kind === 'pause') {
      feed(180)
      feed(220, 0.25)
    }
    if (kind === 'incomplete') interim('Click on the')
    else if (kind === 'unknown') interim('Click Save and choose a folder')
    else interim('Click Save')
    if (kind === 'stale') feed(360, 0.25)
    feed(end - 20)
    assert(!sent.some((m) => m.realtimeInput?.activityEnd), kind)
    feed(20)
    assert(sent.at(-1).realtimeInput.activityEnd, kind)
    assert.equal(log.at(-1)[0], 'voice', kind)
  }
})

test('continuing after early upload invalidates even a formal prefix and late continuation', async (t) => {
  for (const late of [false, true]) {
    const { live, feed, log, sent, final } = duplex(t, 'fast', true)
    feed(460, 0.25)
    const token = log[0][1]
    feed(300)
    assert(sent.at(-1).realtimeInput.activityEnd)
    final('Click')
    feed(260, 0.25)
    if (!late) final(' Save')
    feed(800)
    if (late) final(' Save')
    assert.equal(live.utterance, null)
    assert.deepEqual(log.at(-1), ['cancel', token])
    assert(!log.some(([event]) => event === 'voice'))
    assert.equal(sent.filter((m) => m.realtimeInput?.activityEnd).length, 1)
    assert(!sent.some((m) => m.clientContent))
  }
})

test('separate stop fragments cancel even without a space or punctuation', (t) => {
  for (const stop of ['停止', '暂停', '撤回', 'stop', 'cancel']) {
    const { live, feed, log, final } = duplex(t, 'fast', true)
    feed(460, 0.25)
    final('点击保存')
    final(stop)
    feed(800)
    assert.equal(live.utterance, null)
    assert.equal(log.at(-1)[0], 'cancel')
    assert(!log.some(([event]) => event === 'voice'))
  }
})

test('a still-unattributed continuation or a withdrawal cancels the original activity and drains its tail', (t) => {
  for (const kind of ['continuation', 'withdrawal', 'mute']) {
    const { live, feed, log, sent, final } = duplex(t, 'fast', true)
    feed(400, 0.25)
    const token = log[0][1]
    live.localHint('Click Morning slot', token)
    feed(240)
    if (kind === 'continuation') feed(20, 0.2)
    if (kind === 'withdrawal') final('Click Morning slot, never mind')
    if (kind === 'mute') live.setMic(false)
    feed(300, 0.3)
    final('Click Morning slot')
    feed(400)
    assert.equal(sent.filter((m) => m.realtimeInput?.activityEnd).length, 1)
    assert(!log.some(([event]) => event === 'voice'))
    if (kind !== 'mute') assert.deepEqual(log.at(-1), ['cancel', token])
    assert.equal(live.utterance, null)
  }
})

test('a short provisional decoder token does not delay the provider transcript', (t) => {
  const { live, feed, sent, log } = duplex(t, 'fast', true)
  feed(520, 0.2)
  live.localHint('Clicks', log[0][1])
  feed(300)
  assert(sent.at(-1).realtimeInput.activityEnd)
  assert(live.speaking)
})

test('incomplete interim hypotheses bridge a 440 ms pause without authorizing a model turn', (t) => {
  const { live, sent, log, feed, interim } = duplex(t)
  feed(600, 0.2)
  const token = log[0][1]
  interim('将报表导出为')
  interim('将报表导出为')
  feed(440)
  assert.equal(live.speaking, true)
  assert.deepEqual(log, [
    ['start', token],
    ['preview', token, '将报表导出为'],
  ])
  feed(400, 0.2)
  interim('将报表导出为 PDF')
  feed(400)
  assert.deepEqual(log.slice(2), [
    ['preview', token, '将报表导出为 PDF'],
    ['voice', token],
  ])
  assert.equal(sent.filter((m) => m.realtimeInput?.activityStart).length, 1)
  assert.equal(sent.filter((m) => m.realtimeInput?.activityEnd).length, 1)
  assert.equal(
    sent.some((m) => m.clientContent),
    false,
  )
  assert.equal(live.utterance.text, '')
})

test('a dangling English instruction has a bounded silence extension on both speed settings', async (t) => {
  for (const speed of ['normal', 'fast']) {
    const { log, feed, final, live, sent } = duplex(t, speed)
    feed(200, 0.2)
    final('Export the report as')
    feed(780)
    assert.equal(live.speaking, true)
    feed(20)
    assert.equal(live.speaking, false)
    assert.equal(log.at(-1)[0], 'voice')
    const task = { voice: true, rounds: 1, goal, config }
    const result = await live.next(task, image, new AbortController().signal)
    assert.equal(result[0].name, 'done')
    assert.equal(
      sent.some((m) => m.clientContent),
      false,
    )
  }
})

test('a stop or withdrawal ends the activity and suppresses its trailing audio and late text', (t) => {
  for (const stop of ['停', 'Click Save, never mind', '点击保存，别点']) {
    const { log, feed, interim, final, live, sent } = duplex(t)
    feed(120, 0.2)
    const token = log[0][1]
    interim(stop)
    final('click Send')
    feed(600, 0.2)
    feed(400)
    assert.deepEqual(log, [
      ['start', token],
      ['cancel', token],
    ])
    assert.equal(sent.filter((m) => m.realtimeInput?.activityEnd).length, 1)
    assert.equal(live.utterance, null)
    feed(100, 0.2)
    const next = log.at(-1)[1]
    assert.notEqual(next, token)
    final('Circle Save')
    feed(400)
    assert.deepEqual(log.at(-1), ['voice', next])
  }
})

test('noise, explicit cancellation and microphone shutdown cannot submit stale speech', (t) => {
  const { live, log, feed, interim, final } = duplex(t)
  feed(80, 0.2)
  interim('Click Save')
  feed(400)
  assert.deepEqual(
    log.map((e) => e[0]),
    ['start', 'cancel'],
  )
  final('Late text')
  feed(160, 0.2)
  live.cancelUtterance()
  feed(160, 0.2)
  final('click')
  feed(500)
  feed(120, 0.2)
  live.setMic(false)
  final('click')
  live.setMic(true)
  interim('click')
  live.close()
  assert.equal(live.utterance, null)
  assert.deepEqual(
    log.map((e) => e[0]),
    ['start', 'cancel', 'start', 'start'],
  )
})

test('revised finalized text invalidates the old result even when the tool turn ID matches', async (t) => {
  const { live, feed, final, sent } = duplex(t)
  feed(200, 0.2)
  final('Click Save')
  feed(400)
  const task = { voice: true, rounds: 1, goal, config: { guide: false }, setSpokenGoal: assert.fail }
  await new Promise((resolve) => setTimeout(resolve, 110))
  const pending = live.next(task, image, new AbortController().signal)
  const turn = live.pending.id
  final(' only after confirmation')
  live.socket.receive(call(turn, [{ name: 'click', x: 100, y: 200 }]))
  assert.equal((await pending)[0].name, 'done')
  assert.equal(sent.filter((m) => m.clientContent).length, 1)
})

test('cancelling a pending voice proposal expires its tool ID without waiting for a response', async (t) => {
  const { live, feed, final, sent } = duplex(t)
  feed(120, 0.2)
  final('Circle Save please')
  final('Circle Save please')
  feed(400)
  await new Promise((resolve) => setTimeout(resolve, 110))
  const pending = live.next({ voice: true, rounds: 1, goal, config }, image, new AbortController().signal)
  const turn = live.pending.id
  assert.equal(
    JSON.parse(sent.at(-1).clientContent.turns[0].parts[1].text).currentRequest,
    'Circle Save please',
  )
  live.cancelUtterance()
  await assert.rejects(pending, { name: 'AbortError' })
  live.socket.receive(call(turn))
  assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
})

function spokenTurn(t, text = 'Click Save') {
  const turn = duplex(t)
  turn.feed(160, 0.2)
  if (text) turn.final(text)
  turn.feed(400)
  const token = turn.log[0][1]
  const task = { voice: true, rounds: 1, goal, config: { incremental: true }, setSpokenGoal: assert.fail }
  const signal = new AbortController().signal
  return { ...turn, token, task, signal }
}

function nativeTurn(t, text = 'Click the gear icon', settings = {}) {
  const turn = duplex(t, settings.speed ?? 'fast', true)
  turn.feed(460, 0.2)
  turn.feed(settings.speed === 'normal' ? 500 : 400)
  if (text) turn.final(text)
  const goals = []
  const task = {
    voice: true,
    rounds: 1,
    config: { desktop: true, incremental: true, ...settings },
    setSpokenGoal: (goal) => goals.push(goal),
  }
  return { ...turn, task, goals, controller: new AbortController() }
}

test('native vision starts one tool request before stability but holds even an instant response for 95 ms', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { live, sent, task, goals, controller } = nativeTurn(t)
  const click = [{ name: 'click', x: 520, y: 300, review: 'Confirm Settings' }]
  let delivered = false
  const pending = live.next(task, image, controller.signal).then((actions) => {
    delivered = true
    return actions
  })
  const parts = sent.at(-1).clientContent.turns[0].parts
  assert.equal(parts[0].inlineData.data, image.split(',')[1])
  const request = JSON.parse(parts[1].text)
  assert.equal(request.currentRequest, 'Click the gear icon')
  assert.equal(request.turn, live.pending.id)
  live.socket.receive(call(request.turn, click))
  now += 94
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(delivered, false)
  assert.deepEqual(goals, [])
  now++
  assert.deepEqual(await pending, click)
  assert.deepEqual(goals, ['Click the gear icon'])
  assert.equal(sent.filter((m) => m.clientContent).length, 1)
})

test('a correction invalidates an early vision proposal both in flight and during the stability hold', async (t) => {
  for (const replied of [false, true]) {
    const { live, sent, task, goals, controller, final } = nativeTurn(t, '点击放大镜图标')
    const pending = live.next(task, image, controller.signal)
    const reply = call(live.pending.id, [{ name: 'click', x: 510, y: 150 }])
    if (replied) {
      live.socket.receive(reply)
      await Promise.resolve()
    }
    final('，改成点击日历图标')
    assert.equal(live.pending, null)
    if (!replied) {
      live.socket.receive(reply)
      assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
    }
    const result = await pending
    assert.equal(result[0].name, 'done')
    assert.match(result[0].text, /变更/)
    assert.deepEqual(goals, [])
    assert.equal(sent.filter((m) => m.clientContent).length, 1)
  }
})

test('early vision excludes interim, compound, custom, canvas, OCR, normal and opted-out requests', async (t) => {
  for (const [text, settings] of [
    ['', {}],
    ['Click Save then open Settings', {}],
    ['Click Save', { instructions: 'Only suggest alternatives' }],
    ['Click Save', { desktop: false }],
    ['Click Save', { localOcr: true }],
    ['Click Save', { speed: 'normal' }],
    ['Click Save', { incremental: false }],
  ]) {
    const { live, sent, task, controller, interim } = nativeTurn(t, text, settings)
    if (!text) interim('Click Save')
    const pending = live.next(task, image, controller.signal)
    assert(!sent.some((m) => m.clientContent))
    controller.abort()
    await assert.rejects(pending, { name: 'AbortError' })
  }
})

test('the second observation of a single spoken click accepts only a verification response', async (t) => {
  const { live, sent, socket } = connect(t)
  const signal = new AbortController().signal
  const click = { name: 'click', x: 120, y: 320 }
  const task = {
    voice: true,
    goal: 'Click the gear icon',
    rounds: 2,
    history: [click],
    config: { desktop: true, incremental: true },
  }
  for (const actions of [[click], [click, ...done], [{ name: 'wait', ms: 100 }], done]) {
    const pending = live.next(task, image, signal)
    const request = JSON.parse(sent.at(-1).clientContent.turns[0].parts[1].text)
    assert.match(request.format, /Never repeat the click/)
    assert.deepEqual(request.completedActions, [click])
    socket.receive(call(request.turn, actions))
    if (actions === done) assert.deepEqual(await pending, done)
    else {
      await assert.rejects(pending, /已阻止后续操作/)
      assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
    }
  }
  for (const override of [
    { voice: false },
    { goal: 'Click the gear icon then choose a folder' },
    { history: [] },
    { config: { ...task.config, instructions: 'Use the second tab' } },
    { config: { ...task.config, incremental: false } },
  ]) {
    const pending = live.next({ ...task, ...override }, image, signal)
    socket.receive(call(live.pending.id, [click]))
    assert.deepEqual(await pending, [click])
  }
})

test('only a stable provider transcript can publish a prepared first step, once per utterance', async (t) => {
  const { live, sent, token, task, signal } = spokenTurn(t)
  const candidate = [{ name: 'click', x: 100, y: 200, review: 'Confirm Save' }]
  const goals = []
  let matching = false
  task.matchSpokenPlan = async (text, id, active) => {
    matching = true
    assert.equal(text, 'Click Save')
    assert.equal(id, token)
    assert.equal(active.aborted, false)
    return candidate
  }
  task.setSpokenGoal = (text) => goals.push(text)
  const proposal = live.next(task, image, signal)
  assert(matching)
  assert.deepEqual(goals, [])
  assert.deepEqual(await proposal, candidate)
  assert(performance.now() - live.utterance.updated >= 95)
  assert.equal((await live.next(task, image, signal))[0].name, 'done')
  assert.deepEqual(goals, ['Click Save'])
  assert(!sent.some((m) => m.clientContent))
})

test('a new transcription fragment cancels a slow match and only the stable miss goes to Gemini', async (t) => {
  const { live, final, sent, token, task, signal } = spokenTurn(t)
  const old = Promise.withResolvers()
  const request = Promise.withResolvers()
  const seen = []
  task.activity = { request: request.resolve }
  task.matchSpokenPlan = (text, id, active) => {
    assert.equal(id, token)
    seen.push({ text, active })
    return seen.length === 1 ? old.promise : null
  }
  task.setSpokenGoal = (text) => assert.equal(text, 'Click Save draft')
  const pending = live.next(task, image, signal)
  final(' draft')
  assert(seen[0].active.aborted)
  assert(!live.pending)
  await request.promise
  assert.deepEqual(
    seen.map((v) => v.text),
    ['Click Save', 'Click Save draft'],
  )
  const requests = sent.filter((v) => v.clientContent)
  assert.equal(requests.length, 1)
  const body = JSON.parse(requests[0].clientContent.turns[0].parts[1].text)
  assert.equal(body.currentRequest, 'Click Save draft')
  old.resolve([{ name: 'click', x: 2, y: 3 }])
  live.socket.receive(call(body.turn))
  assert.deepEqual(await pending, done)
})

test('uncommitted speech, opt-out and follow-up rounds never use a prepared proposal', async (t) => {
  const { live, interim, sent, task } = spokenTurn(t, '')
  const abort = new AbortController()
  task.matchSpokenPlan = assert.fail
  interim('Click Save')
  const pending = live.next(task, image, abort.signal)
  abort.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert(!sent.some((m) => m.clientContent))
  for (const params of [{ config: { incremental: false } }, { rounds: 2 }, { voice: false }]) {
    const step = spokenTurn(t)
    const request = Promise.withResolvers()
    const input = { ...task, ...params, setSpokenGoal() {}, activity: { request: request.resolve } }
    const proposed = step.live.next(input, image, step.signal)
    await request.promise
    step.live.socket.receive(call(step.live.pending.id))
    assert.deepEqual(await proposed, done)
    assert.equal(step.sent.filter((m) => m.clientContent).length, 1)
  }
})

test('a withdrawal, a new speaker or a mute aborts local matching even if OCR ignores cancellation', async (t) => {
  for (const cancel of [
    ({ final }) => final(', never mind'),
    ({ interim }) => interim('停'),
    ({ feed }) => feed(20, 0.3),
    ({ live }) => live.setMic(false),
    ({ live }) => live.close(),
  ]) {
    const turn = spokenTurn(t)
    const { task, live, signal, sent } = turn
    let active
    task.matchSpokenPlan = (text, token, current) => {
      active = current
      return new Promise(() => {})
    }
    const pending = live.next(task, image, signal)
    cancel(turn)
    assert(active.aborted)
    await assert.rejects(pending, { name: 'AbortError' })
    assert(!sent.some((m) => m.clientContent))
  }
})

test('local hints can bridge a pause or withdraw their own turn, but never authorize speech', (t) => {
  const { live, feed, log, sent, interim } = duplex(t)
  feed(160, 0.2)
  const token = log[0][1]
  live.localHint('停止', Symbol())
  live.localHint('Click on the', token)
  feed(440)
  assert(live.speaking)
  interim('Click on the')
  live.localHint('Click Save', token)
  feed(340)
  assert(live.speaking)
  feed(20)
  assert(!live.speaking)
  assert.equal(live.utterance.text, '')
  feed(120, 0.2)
  const next = log.at(-1)[1]
  live.localHint('不要', token)
  assert(live.speaking)
  live.localHint('算了', next)
  assert.deepEqual(log.at(-1), ['cancel', next])
  assert(!live.utterance)
  assert(!sent.some((m) => m.clientContent))
})

test('prepared proposals cannot bypass action validation or guide-only mode', async (t) => {
  for (const [guide, candidate, reason] of [
    [true, [{ name: 'click', x: 100, y: 100 }], /仅标注/],
    [false, [{ name: 'mark', x: 1001, y: 100 }], /超出/],
  ]) {
    const { task, live, signal, sent } = spokenTurn(t)
    task.config.guide = guide
    task.matchSpokenPlan = async () => candidate
    await assert.rejects(live.next(task, image, signal), reason)
    assert(!sent.some((m) => m.clientContent))
  }
})

test('prepared OCR clicks require unique final labels before goal writeback and preserve review', async (t) => {
  const box = { text: 'Save', x: 480, y: 720 }
  for (const boxes of [[box], [], [box, box]]) {
    const { task, live, signal, sent } = spokenTurn(t)
    task.config.localOcr = true
    task.matchSpokenPlan = async () => [
      { name: 'click', [ocrTarget]: 'Save', x: 10, y: 20, review: 'Confirm Save' },
    ]
    const goals = []
    task.setSpokenGoal = (text) => goals.push(text)
    const pending = groundedLivePlan(live, task, image, signal, async () => boxes)
    if (boxes.length === 1) {
      assert.deepEqual(await pending, [
        { name: 'click', [ocrTarget]: 'Save', x: 480, y: 720, review: 'Confirm Save' },
      ])
      assert.deepEqual(goals, ['Click Save'])
    } else {
      await assert.rejects(pending, /未找到|多个/)
      assert.deepEqual(goals, [])
    }
    assert(!sent.some((m) => m.clientContent))
  }
})

test('a revision while the final OCR read is pending invalidates even a completed match', async (t) => {
  const { live, task, signal, final } = spokenTurn(t)
  task.config.localOcr = true
  task.matchSpokenPlan = async () => [{ name: 'click', label: 'Save', x: 2, y: 3 }]
  const labels = Promise.withResolvers()
  const result = groundedLivePlan(live, task, image, signal, () => labels.promise)
  await new Promise((resolve) => setTimeout(resolve, 125))
  final(' draft')
  labels.resolve([{ text: 'Save', x: 2, y: 3 }])
  assert.equal((await result)[0].name, 'done')
})

test('a late condition revokes the actual review ID for both matched and model-proposed clicks', async (t) => {
  for (const incremental of [true, false]) {
    const review = Promise.withResolvers()
    const request = Promise.withResolvers()
    const performed = []
    const click = { name: 'click', x: 100, y: 200, label: 'Save' }
    const session = new Session(
      {
        plan(task, signal) {
          task.setSpokenGoal = (text) => {
            session.task.goal = text
          }
          task.matchSpokenPlan = async () => [click]
          task.activity = { request: request.resolve }
          return groundedLivePlan(live, task, image, signal, async () => [{ text: 'Save', x: 100, y: 200 }])
        },
        perform: (a) => performed.push(a),
      },
      (state) => {
        if (state.phase === 'review') review.resolve(state.id)
      },
    )
    Object.assign(session.config, {
      mode: 'live',
      liveProvider: 'gemini',
      desktop: true,
      localOcr: true,
      incremental,
    })
    let pending
    const turns = new SpeechTurns({
      preview: { cancel() {} },
      transcript() {},
      timing() {},
      takeover: () => session.takeOver(),
      stop: () => session.stop(),
      submit: (text) => {
        pending = session.submit(text, { voice: true })
      },
    })
    const { live, socket } = connect(
      t,
      {},
      {
        bargeIn: () => turns.begin(),
        voice: (turn) => turns.finish(turn, 'Act on the latest request.'),
        cancel: (turn) => turns.cancel(turn),
      },
    )
    const final = (text) => socket.receive({ serverContent: { inputTranscription: { text } } })
    live.setMic(true)
    live.audio(voice)
    live.audio(voice)
    final('Click Save')
    for (let i = 0; i < 10; i++) live.audio(silence)
    if (!incremental) {
      await request.promise
      socket.receive(call(live.pending.id, [click]))
    }
    const id = await review.promise
    assert.equal(session.task.goal, 'Click Save')
    final('  ')
    final('Click Save')
    assert.equal(session.approval.id, id)
    final(' only when all fields are filled')
    assert.equal(session.approval, null)
    assert.equal(session.state.phase, 'idle')
    session.review(id, true)
    await pending
    assert.deepEqual(performed, [])
  }
})
