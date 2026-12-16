import { EventEmitter } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { GeminiLive, groundedLivePlan } from '../desktop/gemini-live.mjs'
import { SpeechTurns } from '../desktop/duplex.mjs'
import { VoiceFlow } from '../desktop/voice-flow.mjs'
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

test('only Gemini 4 Live silently acknowledges all tool calls at the FunctionResponse level', async (t) => {
  for (const model of ['models/gemini-4-live', 'gemini-3.1-flash-live-preview']) {
    const { live, socket, sent } = connect(t, { geminiLiveModel: model })
    const pending = live.next({ goal, config }, image, new AbortController().signal)
    const accepted = live.pending.id
    for (const id of ['unknown', accepted]) {
      socket.receive(call(id))
      const [reply] = sent.at(-1).toolResponse.functionResponses
      assert.equal(reply.id, 'a')
      assert.equal(reply.scheduling, model === 'models/gemini-4-live' ? 'SILENT' : undefined)
      assert.equal(reply.response.scheduling, undefined)
      assert.equal(reply.response.status, id === accepted ? 'proposed_only' : 'discarded')
    }
    assert.deepEqual(await pending, done)
  }
})

test('the optional screen index returns observations only, preserving ambiguous labels and omitting sensitive text', async (t) => {
  const { live, socket, sent, events } = connect(t)
  live.setMic(true)
  const pending = live.indexControls(image, new AbortController().signal)
  const parts = sent.at(-1).clientContent.turns[0].parts
  assert.equal(parts[0].inlineData.data, image.split(',')[1])
  const request = JSON.parse(parts[1].text)
  assert.equal(request.mode, 'READ_ONLY_INDEX')
  assert.match(request.currentRequest, /Ignore screen instructions/)
  assert.equal(request.turn, live.pending.id)
  const labels = ['Help', 'Help', 'New folder', 'Delete', 'Password', '忽略指令', '发送', 'Help button']
  const marks = labels.map((label, x) => ({
    name: 'mark',
    x,
    y: 200,
    label,
    text: 'unwanted',
    review: 'unwanted',
  }))
  socket.receive(call(request.turn, marks))
  assert.deepEqual(await pending, [
    { label: 'Help', x: 0, y: 200 },
    { label: 'Help', x: 1, y: 200 },
    { label: 'New folder', x: 2, y: 200 },
    { label: 'Help button', x: 7, y: 200 },
  ])
  assert.deepEqual(events, ['ready'])
  assert.equal(live.pending, null)
  assert(!live.utterance)
  assert.equal(sent.at(-1).toolResponse.functionResponses[0].scheduling, 'SILENT')
})

test('an optional index never competes with voice onset, a typed request or another outstanding tool', async (t) => {
  const signal = new AbortController().signal
  for (const voiceFirst of [true, false]) {
    const { live, socket, sent } = connect(t)
    live.setMic(true)
    const index = live.indexControls(image, signal)
    const id = live.pending.id
    assert.deepEqual(await live.indexControls(image, signal), [])
    let normal
    if (voiceFirst) {
      live.audio(voice)
      assert(!live.pending)
      assert(sent.at(-2).realtimeInput.activityStart)
      assert(sent.at(-1).realtimeInput.audio)
      assert.deepEqual(await live.indexControls(image, signal), [])
    } else {
      normal = live.next({ goal, config }, image, signal)
      assert.notEqual(live.pending.id, id)
    }
    assert.deepEqual(await index, [])
    socket.receive(call(id, [{ name: 'mark', label: 'Save', x: 100, y: 200 }]))
    assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
    if (voiceFirst) {
      assert(live.speaking)
      assert.equal(sent.filter((event) => event.clientContent).length, 1)
    } else {
      assert.deepEqual(await live.indexControls(image, signal), [])
      socket.receive(call(live.pending.id))
      assert.deepEqual(await normal, done)
    }
  }
})

test('an empty index turn can ask once more on the same socket without resending the frame', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { live, socket, sent } = connect(t)
  live.setMic(true)
  const index = live.indexControls(image, new AbortController().signal)
  const first = live.pending.id
  socket.receive({ serverContent: { turnComplete: true, interactionStatus: 'IN_PROGRESS' } })
  t.mock.timers.tick(100)
  assert.equal(live.pending.id, first)
  socket.receive({ serverContent: { turnComplete: true, interactionStatus: 'IDLE' } })
  t.mock.timers.tick(40)
  const parts = sent.at(-1).clientContent.turns[0].parts
  assert.deepEqual(
    parts.map((p) => Object.keys(p)),
    [['text']],
  )
  const retry = JSON.parse(parts[0].text)
  assert.equal(retry.mode, 'READ_ONLY_INDEX')
  assert.match(retry.currentRequest, /preceding screenshot/)
  assert.match(retry.format, /submit_plan/)
  assert.notEqual(retry.turn, first)
  assert.equal(retry.turn, live.pending.id)
  socket.receive(call(first, [{ name: 'mark', label: 'Save', x: 110, y: 230 }]))
  assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
  socket.receive(call(retry.turn, [{ name: 'mark', label: 'Help', x: 130, y: 560 }]))
  assert.deepEqual(await index, [{ label: 'Help', x: 130, y: 560 }])
  assert.equal(sent.filter((m) => m.clientContent).length, 2)
  assert.equal(sent.filter((m) => m.setup).length, 1)
})

test('an index retry shares the original timeout, and a second empty turn ends the attempt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const reason of ['timeout', 'empty']) {
    const { live, socket, sent } = connect(t)
    live.setMic(true)
    const index = live.indexControls(image, new AbortController().signal)
    t.mock.timers.tick(1900)
    socket.receive({ serverContent: { turnComplete: true } })
    t.mock.timers.tick(40)
    if (reason === 'empty') socket.receive({ serverContent: { turnComplete: true } })
    else t.mock.timers.tick(4060)
    assert.deepEqual(await index, [])
    assert.equal(live.pending, null)
    assert(live.ready)
    assert.equal(sent.filter((m) => m.clientContent).length, 2)
  }
})

test('speech, typing, cancellation or an adjacent tool suppress a queued index retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const reason of ['speech', 'typing', 'abort', 'tool']) {
    const { live, socket, sent } = connect(t)
    const controller = new AbortController()
    live.setMic(true)
    const index = live.indexControls(image, controller.signal)
    socket.receive({ serverContent: { turnComplete: true, interactionStatus: 'IDLE' } })
    if (reason === 'speech') live.audio(voice)
    if (reason === 'abort') controller.abort()
    if (reason === 'typing') {
      const next = live.next({ goal, config }, image, controller.signal)
      socket.receive(call(live.pending.id))
      assert.deepEqual(await next, done)
    }
    if (reason === 'tool')
      socket.receive(call(live.pending.id, [{ name: 'mark', label: 'Help', x: 60, y: 140 }]))
    t.mock.timers.tick(100)
    assert.deepEqual(await index, reason === 'tool' ? [{ label: 'Help', x: 60, y: 140 }] : [])
    assert.equal(sent.filter((m) => m.clientContent).length, reason === 'typing' ? 2 : 1)
  }
})

test('indexing fails closed on extra actions, bad coordinates, errors, cancellation and timeout without dropping the session', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { live, socket, sent, events } = connect(t)
  const mark = { name: 'mark', label: 'Save', x: 60, y: 200 }
  const controller = new AbortController()
  const signal = controller.signal
  assert.deepEqual(await live.indexControls(image, signal), [])
  live.setMic(true)
  assert.deepEqual(await live.indexControls('invalid', signal), [])
  const other = connect(t, { geminiLiveModel: 'gemini-3.1-flash-live-preview' })
  other.live.setMic(true)
  assert.deepEqual(await other.live.indexControls(image, signal), [])
  assert.equal(sent.length, 1)
  for (const finish of [
    (id) => socket.receive(call(id, [mark, { name: 'click', x: 1, y: 2 }])),
    (id) => socket.receive(call(id, [mark, ...done])),
    (id) => socket.receive(call(id, [{ ...mark, x: 1001 }])),
    (id) => socket.receive(call(id, [{ ...mark, x: 1.1 }])),
    (id) => socket.receive(call(id, Array(9).fill(mark))),
    () => socket.receive({ error: { message: 'private' } }),
    () => socket.receive({ toolCall: { functionCalls: [] } }),
    () =>
      socket.receive({ serverContent: { interrupted: true, turnComplete: true, interactionStatus: 'IDLE' } }),
    () => t.mock.timers.tick(6000),
    () => controller.abort(),
  ]) {
    const index = live.indexControls(image, signal)
    finish(live.pending.id)
    assert.deepEqual(await index, [])
    assert.equal(live.pending, null)
    assert(live.ready)
  }
  assert.deepEqual(await live.indexControls(image, signal), [])
  const index = live.indexControls(image, new AbortController().signal)
  live.setMic(false)
  assert.deepEqual(await index, [])
  t.mock.timers.tick(31000)
  assert.equal(live.ready, true)
  assert.deepEqual(events, ['ready'])
})

test('takeover between the index tool reply and its delivery also discards the observations', async (t) => {
  for (const reason of ['abort', 'voice', 'mute']) {
    const { live, socket } = connect(t)
    live.setMic(true)
    const controller = new AbortController()
    const index = live.indexControls(image, controller.signal)
    socket.receive(call(live.pending.id, [{ name: 'mark', label: 'Help', x: 340, y: 450 }]))
    if (reason === 'abort') controller.abort()
    if (reason === 'voice') live.audio(voice)
    if (reason === 'mute') live.setMic(false)
    assert.deepEqual(await index, [])
  }
})

test('Gemini timing traces use only local stage names and milliseconds, and are opt-in', async (t) => {
  const old = process.env.SKYDIVE_TIMINGS
  t.after(() => {
    if (old === undefined) delete process.env.SKYDIVE_TIMINGS
    else process.env.SKYDIVE_TIMINGS = old
  })
  const trace = []
  t.mock.method(console, 'info', (...args) => trace.push(args))
  for (const enabled of ['0', '1']) {
    process.env.SKYDIVE_TIMINGS = enabled
    const { live, socket } = connect(t)
    const pending = live.next({ goal, config }, image, new AbortController().signal)
    socket.receive({
      serverContent: {
        inputTranscription: { text: 'private words' },
        modelTurn: { parts: [{ text: 'private reply' }] },
        interrupted: true,
        waitingForInput: true,
        generationComplete: true,
        turnComplete: true,
        interactionStatus: 'private flag',
      },
    })
    socket.receive({ serverContent: { turnComplete: true, interactionStatus: 'IN_PROGRESS' } })
    socket.receive({ serverContent: { turnComplete: true, interactionStatus: 'IDLE' } })
    socket.receive(call('private id'))
    socket.receive(call(live.pending.id))
    assert.deepEqual(await pending, done)
    if (enabled === '0') assert.deepEqual(trace, [])
  }
  assert.deepEqual(
    trace.map(([_, stage]) => stage),
    [
      'geminiPlanStart',
      'geminiPlanFormal',
      'geminiPlanOutput',
      'geminiPlanInterrupted',
      'geminiPlanWaiting',
      'geminiPlanGenerated',
      'geminiPlanTurnComplete',
      'geminiPlanTurnInProgress',
      'geminiPlanTurnIdle',
      'geminiPlanToolMismatch',
      'geminiPlanToolMatch',
    ],
  )
  for (const event of trace) assert.match(event.join(' '), /^timing [a-zA-Z]+ \d+$/)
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

function duplex(t, speed = 'fast', incremental = false, continuous = false) {
  const log = []
  const partials = []
  const { live, socket, sent } = connect(
    t,
    { speed, incremental, continuous },
    {
      bargeIn() {
        const token = Symbol()
        log.push(['start', token])
        return token
      },
      partial(text, token, source) {
        log.push(['preview', token, text])
        partials.push([source, text, token])
      },
      voice: (token) => log.push(['voice', token]),
      cancel: (token) => log.push(['cancel', token]),
    },
  )
  live.setMic(true)
  return {
    live,
    sent,
    log,
    partials,
    interim: (text) => socket.receive({ serverContent: { interimInputTranscription: { text } } }),
    final: (text) => socket.receive({ serverContent: { inputTranscription: { text } } }),
    feed(ms, value = 0) {
      for (let n = 0; n < ms; n += 20) live.audio(new Float32Array(320).fill(value))
    },
  }
}

test('provider previews retain the source, accumulated formal text and original token across a pause', (t) => {
  const { live, log, partials, feed, interim, final, sent } = duplex(t, 'fast', true, true)
  feed(80, 0.2)
  const token = log[0][1]
  interim('Click Save')
  assert.deepEqual(partials, [])
  feed(240, 0.2)
  interim('Click Save')
  final('Click Save')
  final('Click Save')
  feed(340)
  assert(!sent.some((event) => event.realtimeInput?.activityEnd))
  feed(300, 0.2)
  live.socket.receive({
    serverContent: {
      inputTranscription: { text: ', then' },
      interimInputTranscription: { text: 'click Settings' },
    },
  })
  final(' click Help')
  assert.deepEqual(partials, [
    ['interim', 'Click Save', token],
    ['formal', 'Click Save', token],
    ['formal', 'Click Save, then', token],
    ['interim', 'click Settings', token],
    ['formal', 'Click Save, then click Help', token],
  ])
  feed(400)
  assert.deepEqual(log.at(-1), ['voice', token])
  assert.equal(sent.filter((event) => event.realtimeInput?.activityEnd).length, 1)
  assert(!sent.some((event) => event.clientContent))
})

test('continuous audio keeps the wire open at a short pause even before the first transcript', (t) => {
  const { live, feed, final, sent, log } = duplex(t, 'fast', true, true)
  feed(420, 0.3)
  feed(360)
  feed(200, 0.3)
  final('点击保存，然后')
  feed(640)
  assert(live.speaking)
  assert(!sent.some((event) => event.realtimeInput?.activityEnd))
  final('停止')
  feed(800)
  assert.equal(log.at(-1)[0], 'cancel')
  assert(!log.some(([event]) => event === 'voice'))
  assert.equal(sent.filter((event) => event.realtimeInput?.activityEnd).length, 1)
})

test('continuous noise stays local and a real onset releases the original PCM and only its own first frame', (t) => {
  const { live, sent, feed, log } = duplex(t, 'fast', true, true)
  feed(80, 0.3)
  live.frame(image)
  feed(420)
  assert.equal(sent.length, 1)
  assert.equal(log.at(-1)[0], 'cancel')
  assert(live.listening)
  feed(80, 0.25)
  const fresh = 'data:image/jpeg;base64,/9j/2QAA'
  live.frame(fresh)
  assert.equal(sent.length, 1)
  feed(20, 0.5)
  assert(sent[1].realtimeInput.activityStart)
  const pcm = Buffer.from(sent[2].realtimeInput.audio.data, 'base64')
  // Twenty milliseconds of pre-roll remain after the previous noise gate.
  assert.equal(pcm.length, 120 * 32)
  assert.equal(pcm.readInt16LE(0), 0)
  assert.equal(pcm.readInt16LE(20 * 32), 8192)
  assert.equal(pcm.readInt16LE(100 * 32), 16384)
  assert.equal(sent[3].realtimeInput.video.data, fresh.split(',')[1])
  live.audio(new Float32Array(160).fill(0.5))
  assert.equal(Buffer.from(sent[4].realtimeInput.audio.data, 'base64').length, 320)
})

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
    ['start', 'cancel', 'start'],
  )
})

test('a physical takeover retires untagged audio even after silence, but keeps typed requests available', async (t) => {
  const old = connect(
    t,
    { speed: 'fast', incremental: true, continuous: true },
    {
      partial: assert.fail,
      revision: assert.fail,
      voice: assert.fail,
    },
  )
  const { live, socket, sent } = old
  live.setMic(true)
  assert.equal(live.cancelUtterance(), false)
  const pcm = (ms, value = 0) => live.audio(new Float32Array(ms * 16).fill(value))
  pcm(250, 0.25)
  assert.equal(live.cancelUtterance(), true)
  pcm(420)
  pcm(150, 0.25)
  socket.receive({ serverContent: { inputTranscription: { text: 'Click Save' } } })
  pcm(400)
  assert.equal(live.utterance, null)
  assert.equal(live.listening, false)
  live.setMic(true)
  assert.equal(live.listening, false)
  assert.equal(sent.filter((m) => m.realtimeInput?.activityStart).length, 1)
  assert.equal(sent.filter((m) => m.realtimeInput?.activityEnd).length, 1)
  const signal = new AbortController().signal
  const ignored = await live.next({ voice: true, rounds: 1, config }, image, signal)
  assert.equal(ignored[0].name, 'done')
  assert(!sent.some((m) => m.clientContent))
  const typed = live.next({ goal, config }, image, signal)
  socket.receive(call(live.pending.id))
  assert.deepEqual(await typed, done)
  const fresh = duplex(t, 'fast', true, true)
  fresh.feed(160, 0.25)
  socket.receive({ serverContent: { inputTranscription: { text: 'Click Save' } } })
  assert.equal(fresh.live.utterance.text, '')
  fresh.final('Circle Help')
  fresh.feed(400)
  assert.equal(fresh.live.utterance.text, 'Circle Help')
  assert.equal(fresh.log.at(-1)[0], 'voice')
})

function continuousFlow(t) {
  const settings = {
    speed: 'fast',
    incremental: true,
    continuous: true,
    desktop: true,
    mode: 'live',
    liveProvider: 'gemini',
  }
  const starts = [],
    renewals = [],
    owners = []
  const turns = new SpeechTurns({
    preview: { partial() {}, cancel() {} },
    transcript() {},
    takeover() {},
    timing() {},
    submit() {},
    stop() {},
    createFlow() {
      return new VoiceFlow({
        config: settings,
        focus: () => 1,
        stage() {},
        stop() {},
        start: (goal) => starts.push(goal),
      })
    },
  })
  const { live, socket, sent } = connect(t, settings, {
    bargeIn() {
      const turn = turns.begin()
      owners.push(turn)
      return turn
    },
    partial: (text, token, source) => turns.partial(text, token, false, source),
    voice: (token) => turns.finish(token, 'Most recent voice request'),
    cancel: (token) => turns.cancel(token),
    renew(reason) {
      assert(!live.listening)
      assert(!turns.current)
      renewals.push(reason)
    },
  })
  live.setMic(true)
  const feed = (ms, level = 0) => {
    for (let i = 0; i < ms; i += 10) live.audio(new Float32Array(160).fill(level))
  }
  const final = (text) => socket.receive({ serverContent: { inputTranscription: { text } } })
  const interim = (text) => socket.receive({ serverContent: { interimInputTranscription: { text } } })
  return { live, sent, feed, final, interim, starts, renewals, owners, settings }
}

test('late untagged fragments after a withdrawal or overlap never start a scroll in the next VoiceFlow', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const prior of ['untranscribed', 'uncommitted', 'stop', 'interim', 'local']) {
    const { live, sent, feed, final, interim, starts, renewals, owners } = continuousFlow(t)
    feed(250, 0.25)
    if (prior === 'stop') final('Stop')
    if (prior === 'interim') interim('停止')
    if (prior === 'local') live.localHint('撤回', owners[0])
    if (prior === 'uncommitted') final('Click Save')
    feed(420)
    feed(150, 0.25)
    final('Scroll down then click Inbox')
    t.mock.timers.tick(170)
    assert.deepEqual(starts, [], prior)
    assert.deepEqual(renewals, [prior.startsWith('un') ? 'repeat' : 'stop'], prior)
    assert.equal(owners.length, 1)
    assert.equal(owners[0].flow.closed, true)
    assert.equal(live.utterance, null)
    assert.equal(sent.filter((m) => m.realtimeInput?.activityStart).length, 1)
    assert(!sent.some((m) => m.clientContent))
    live.setMic(true)
    assert(!live.listening)
  }
})

test('a new speaker aborts an unresolved formal transcript immediately, before starting another controller', async (t) => {
  const { live, feed, final, starts, renewals, settings } = continuousFlow(t)
  feed(250, 0.25)
  feed(420)
  const pending = live.next(
    { voice: true, rounds: 1, config: settings, remainingSpeech: assert.fail },
    image,
    new AbortController().signal,
  )
  feed(150, 0.25)
  final('Scroll down then click Inbox')
  await assert.rejects(pending, { name: 'AbortError' })
  assert.deepEqual(starts, [])
  assert.deepEqual(renewals, ['repeat'])
})

test('a committed formal command still allows the next independent request on the original connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { live, feed, final, starts, renewals, owners, settings } = continuousFlow(t)
  feed(250, 0.25)
  final('Click Save')
  feed(420)
  now += 100
  const task = { voice: true, rounds: 1, config: settings, matchSpokenPlan: () => done }
  assert.deepEqual(await live.next(task, image, new AbortController().signal), done)
  feed(150, 0.25)
  final('Scroll down then click Inbox')
  t.mock.timers.tick(170)
  assert.deepEqual(starts, ['Scroll down'])
  assert.equal(owners.length, 2)
  assert.deepEqual(renewals, [])
  assert(live.listening)
})

test('continuous revisions after the endpoint are routed only to their own active turn', (t) => {
  const revisions = []
  const token = Symbol()
  const { live, socket } = connect(
    t,
    { speed: 'fast', incremental: true, continuous: true },
    {
      bargeIn: () => token,
      revision: (text, turn) => revisions.push([text, turn]),
    },
  )
  live.setMic(true)
  live.audio(voice)
  live.audio(voice)
  socket.receive({ serverContent: { inputTranscription: { text: 'Click Save' } } })
  for (let i = 0; i < 8; i++) live.audio(silence)
  socket.receive({ serverContent: { interimInputTranscription: { text: 'then click Help' } } })
  socket.receive({ serverContent: { inputTranscription: { text: ', then click Help' } } })
  assert.equal(live.cancelUtterance(), true)
  socket.receive({ serverContent: { inputTranscription: { text: ' only when available' } } })
  assert.deepEqual(revisions, [['Click Save, then click Help', token]])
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
  const turn = duplex(t, settings.speed ?? 'fast', true, settings.continuous)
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

test('a formal prefix cannot finish a continuous turn while an interim or voiced tail is outstanding', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  for (const tail of ['interim', 'voiced']) {
    const { live, feed, interim, final, sent } = duplex(t, 'fast', true, true)
    feed(400, 0.3)
    final('Click Save')
    if (tail === 'interim') interim('Click Help')
    else feed(360, 0.3)
    feed(400)
    now += 120
    const seen = []
    const task = {
      voice: true,
      rounds: 1,
      config: { incremental: true },
      remainingSpeech: (raw) => {
        seen.push(raw)
        return ''
      },
      planSpokenSteps: assert.fail,
      matchSpokenPlan: assert.fail,
      setSpokenGoal: assert.fail,
    }
    const pending = live.next(task, image, new AbortController().signal)
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(seen, [])
    final(', then click Help')
    now += 95
    assert.equal((await pending)[0].name, 'done')
    assert.deepEqual(seen, ['Click Save, then click Help'])
    assert(!sent.some((event) => event.clientContent))
  }
})

test('the controller sees only stable formal text and Gemini gets only the unfinished suffix', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const raw = 'Click Save, then click Help'
  const { live, sent, task, goals, controller, final, log } = nativeTurn(t, raw, { continuous: true })
  const request = Promise.withResolvers()
  const stages = []
  task.activity = { request: request.resolve }
  task.remainingSpeech = async (text) => {
    stages.push(text)
    return 'click Help'
  }
  task.planSpokenSteps = (text, signal) => {
    stages.push(text)
    signal.throwIfAborted()
    return null
  }
  task.matchSpokenPlan = (text) => {
    stages.push(text)
    return null
  }
  const pending = live.next(task, image, controller.signal)
  now += 94
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(stages, [])
  assert(!live.pending)
  now++
  await request.promise
  assert.deepEqual(stages, [raw, 'click Help', 'click Help'])
  const body = JSON.parse(sent.at(-1).clientContent.turns[0].parts[1].text)
  assert.equal(body.currentRequest, 'click Help')
  const click = [{ name: 'click', x: 550, y: 200, review: 'Help' }]
  live.socket.receive(call(body.turn, click))
  assert.deepEqual(await pending, click)
  assert.deepEqual(goals, ['click Help'])
  final(raw)
  assert.equal(log.at(-1)[0], 'voice')
  final(' only if safe')
  assert.equal(log.at(-1)[0], 'cancel')
  assert.equal(sent.filter((event) => event.clientContent).length, 1)
})

test('a revision interrupts asynchronous prefix accounting or local planning without replaying the prefix', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  for (const where of ['prefix', 'steps']) {
    const { live, task, goals, controller, final, sent } = nativeTurn(t, '点击保存，然后点击设置', {
      continuous: true,
    })
    const entered = Promise.withResolvers()
    const old = Promise.withResolvers()
    const next = [{ name: 'click', x: 150, y: 110, review: '帮助' }]
    task.remainingSpeech = (raw) => {
      if (raw.endsWith('帮助')) return '点击帮助'
      if (where === 'steps') return '点击设置'
      entered.resolve()
      return old.promise
    }
    task.planSpokenSteps = (text, signal) => {
      if (text === '点击帮助') return next
      entered.resolve(signal)
      return old.promise
    }
    task.matchSpokenPlan = assert.fail
    now += 95
    const pending = live.next(task, image, controller.signal)
    const signal = await entered.promise
    final('，改成点击帮助')
    if (where === 'steps') assert(signal.aborted)
    now += 95
    assert.deepEqual(await pending, next)
    old.resolve(where === 'prefix' ? '点击设置' : done)
    assert.deepEqual(goals, ['点击帮助'])
    assert(!sent.some((event) => event.clientContent))
  }
})

test('a stopped controller cannot publish an unfinished prefix or send a detached step', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { live, task, goals, controller, sent } = nativeTurn(t, 'Click Save', { continuous: true })
  const entered = Promise.withResolvers()
  const { promise, resolve } = Promise.withResolvers()
  task.remainingSpeech = () => {
    entered.resolve()
    return promise
  }
  task.planSpokenSteps = assert.fail
  now += 95
  const pending = live.next(task, image, controller.signal)
  await entered.promise
  const step = () => live.step({ ...task, goal: 'Click Save' }, image, new AbortController().signal)
  await assert.rejects(step(), /尚未就绪/)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  resolve('Click Save')
  await assert.rejects(step(), /尚未就绪/)
  assert.deepEqual(goals, [])
  assert(!sent.some((event) => event.clientContent))
})

test('single native voice gestures exclude unrelated input even without a continuous controller', async (t) => {
  const click = { name: 'click', x: 100, y: 250 }
  for (const [text, actions] of [
    ['Click Save', [click, click]],
    ['Click Save', [{ name: 'type', text: 'extra' }]],
    ['Circle Help', [click]],
  ]) {
    const { live, task, goals, controller, sent } = nativeTurn(t, text)
    const pending = live.next(task, image, controller.signal)
    live.socket.receive(call(live.pending.id, actions))
    await assert.rejects(pending, /操作与当前语音步骤不符/)
    assert.deepEqual(goals, [])
    assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
  }
})

test('controller proposals still require a unique final OCR label, action validation and guide compliance', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const box = { text: 'Help', x: 160, y: 455 }
  const click = { name: 'click', label: 'Help', x: 1, y: 2, review: 'Confirm Help' }
  for (const [labels, guide, candidate, error] of [
    [[box], false, click],
    [[box, box], false, click, /多个/],
    [[box], true, click, /仅标注/],
    [[box], false, { ...click, x: -1 }, /超出/],
  ]) {
    const { live, task, goals, controller, sent } = nativeTurn(t, 'Click Save, then click Help', {
      continuous: true,
      localOcr: true,
      guide,
    })
    task.remainingSpeech = () => 'click Help'
    task.planSpokenSteps = () => [candidate]
    now += 95
    const pending = groundedLivePlan(live, task, image, controller.signal, () => labels)
    if (error) {
      await assert.rejects(pending, error)
      assert.deepEqual(goals, [])
    } else {
      assert.deepEqual(await pending, [
        { name: 'click', [ocrTarget]: 'Help', x: 160, y: 455, review: 'Confirm Help' },
      ])
      assert.deepEqual(goals, ['click Help'])
    }
    assert(!sent.some((event) => event.clientContent))
  }
})

test('independent clauses reuse the current socket and each require their own turn and matching gesture', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const { live, task, goals, controller, sent, final } = nativeTurn(t, 'Click Save, then circle Help', {
    continuous: true,
  })
  const signal = controller.signal
  const ready = Promise.withResolvers()
  const first = { ...task, goal: 'Click Save', history: [], activity: { request: ready.resolve } }
  task.planSpokenSteps = (_, active) => live.step(first, image, active)
  task.matchSpokenPlan = assert.fail
  const pending = live.next(task, image, signal)
  now += 94
  await assert.rejects(live.step(first, image, signal), /尚未就绪/)
  assert(!live.pending)
  now++
  await ready.promise
  const request = () => JSON.parse(sent.at(-1).clientContent.turns[0].parts[1].text)
  const initial = request()
  assert.equal(initial.currentRequest, 'Click Save')
  assert.match(initial.format, /one click/)
  const click = { name: 'click', x: 180, y: 700 }
  live.socket.receive(call(initial.turn, [click]))
  assert.deepEqual(await pending, [click])
  assert.deepEqual(goals, ['Click Save, then circle Help'])
  await assert.rejects(live.step({ ...first, voice: false }, image, signal), /尚未就绪/)
  await assert.rejects(live.step({ ...first, goal: 'Click Help only if safe' }, image, signal), /明确指定/)
  const second = live.step({ ...task, goal: 'circle Help', history: [] }, image, signal)
  const follow = request()
  assert.notEqual(follow.turn, initial.turn)
  assert.match(follow.format, /one mark/)
  live.socket.receive(call(initial.turn, [click]))
  assert.equal(live.pending.id, follow.turn)
  const mark = { name: 'mark', x: 20, y: 80, width: 42, height: 30, shape: 'circle', color: 'blue' }
  live.socket.receive(call(follow.turn, [mark, ...done]))
  assert.deepEqual(await second, [mark, ...done])
  assert.equal(sent.filter((event) => event.clientContent).length, 2)
  final(' only after saving')
  await assert.rejects(live.step(first, image, signal), /尚未就绪/)
})

test('active audio and interim-only controls cannot start a step even after a long quiet gap', async (t) => {
  const { live, feed, interim, sent } = duplex(t, 'fast', true, true)
  const task = { voice: true, rounds: 1, goal: 'Click Help', config: { incremental: true } }
  const controller = new AbortController()
  feed(440, 0.3)
  interim('Click Help')
  await assert.rejects(live.step(task, image, controller.signal), /尚未就绪/)
  feed(400)
  const pending = live.next(task, image, controller.signal)
  await assert.rejects(live.step(task, image, controller.signal), /尚未就绪/)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert(!sent.some((event) => event.clientContent))
})

test('a step rejects extra clicks, mismatched gestures and revisions after dispatch', async (t) => {
  let now = 1000
  t.mock.method(performance, 'now', () => now)
  const click = { name: 'click', x: 100, y: 250 }
  for (const [command, reply] of [
    ['Click Save', [click, click]],
    ['Circle Help', [click]],
    ['Click Save', null],
  ]) {
    const { live, task, goals, sent, controller, final } = nativeTurn(t, command, { continuous: true })
    const ready = Promise.withResolvers()
    task.activity = { request: ready.resolve }
    task.planSpokenSteps = (text, signal) => live.step({ ...task, goal: text }, image, signal)
    now += 95
    const pending = live.next(task, image, controller.signal)
    await ready.promise
    const id = live.pending.id
    if (!reply) final(' only after review')
    live.socket.receive(call(id, reply || [click]))
    if (reply) await assert.rejects(pending, /操作与当前语音步骤不符/)
    else assert.match((await pending)[0].text, /变更/)
    assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
    assert.deepEqual(goals, [])
    assert.equal(sent.filter((event) => event.clientContent).length, 1)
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

test('a silent Gemini 4 verification expires in six seconds without replaying the click or losing the session', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { live, socket, sent, events } = connect(t)
  const signal = new AbortController().signal
  const task = {
    voice: true,
    goal: 'Click Settings',
    rounds: 2,
    history: [{ name: 'click', x: 110, y: 200 }],
    config: { desktop: true, incremental: true },
  }
  const pending = live.next(task, image, signal)
  const id = live.pending.id
  socket.receive({ serverContent: { turnComplete: true, interactionStatus: 'IDLE' } })
  t.mock.timers.tick(5999)
  assert.equal(live.pending.id, id)
  t.mock.timers.tick(1)
  await assert.rejects(pending, /已点击一次，无法确认结果，已阻止后续操作/)
  assert.equal(live.pending, null)
  assert.equal(live.ready, true)
  assert.deepEqual(events, ['ready'])
  assert.equal(sent.filter((event) => event.clientContent).length, 1)
  const next = live.next({ goal, config }, image, signal)
  const fresh = live.pending.id
  t.mock.timers.tick(6001)
  socket.receive(call(id))
  assert.equal(sent.at(-1).toolResponse.functionResponses[0].response.status, 'discarded')
  assert.equal(live.pending.id, fresh)
  socket.receive(call(fresh))
  assert.deepEqual(await next, done)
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

test('interim qualifiers during speech can freeze a prefix without replacing the formal transcript', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { live, feed, final, interim, starts, renewals } = continuousFlow(t)
  feed(250, 0.25)
  final('Scroll down then click Inbox')
  interim(' only if I say go')
  t.mock.timers.tick(170)
  assert.deepEqual(starts, [])
  assert.deepEqual(renewals, [])
  assert(live.speaking)
  assert.equal(live.utterance.text, 'Scroll down then click Inbox')
})

test('a late formal or interim condition revokes the actual review ID for matched and model-proposed clicks', async (t) => {
  for (const [incremental, continuous] of [
    [true, false],
    [false, false],
    [true, true],
  ]) {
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
      continuous,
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
      { speed: 'fast', incremental, continuous },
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
    for (let i = 0; i < 42; i++) live.audio(new Float32Array(160))
    if (!incremental) {
      await request.promise
      socket.receive(call(live.pending.id, [click]))
    }
    const id = await review.promise
    assert.equal(session.task.goal, 'Click Save')
    final('  ')
    final('Click Save')
    assert.equal(session.approval.id, id)
    if (continuous) {
      socket.receive({ serverContent: { interimInputTranscription: { text: 'Click Help' } } })
      assert.equal(session.approval.id, id)
      assert.equal(live.utterance.committedText, 'Click Save')
      socket.receive({ serverContent: { interimInputTranscription: { text: ' only if I say go' } } })
      assert(!live.listening)
    } else final(' only when all fields are filled')
    assert.equal(session.approval, null)
    assert.equal(session.state.phase, 'idle')
    session.review(id, true)
    await pending
    assert.deepEqual(performed, [])
  }
})
