import { EventEmitter } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { GeminiLive, groundedLivePlan } from '../desktop/gemini-live.mjs'
import { ocrTarget } from '../src/actions.mjs'
import { Activity } from '../src/activity.mjs'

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

function duplex(t, speed = 'fast') {
  const log = []
  const { live, socket, sent } = connect(
    t,
    { speed },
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
