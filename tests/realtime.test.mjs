import { EventEmitter } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Live } from '../desktop/realtime.mjs'

class Fake extends EventEmitter {
  readyState = 1
  bufferedAmount = 0
  sent = []
  send(raw) {
    this.sent.push(JSON.parse(raw))
  }
  close() {
    this.readyState = 3
  }
}

test('live audio, bounded frames and cancelled turn never resolving a new request', async () => {
  const events = []
  const live = new Live(
    { realtimeKey: 'test' },
    {
      ready: () => events.push('ready'),
      bargeIn: () => events.push('barge'),
      voice: () => events.push('voice'),
    },
    Fake,
  )
  const receive = (type, response) => live.socket.emit('message', JSON.stringify({ type, response }))
  receive('session.created')
  receive('session.updated')
  const { sent } = live.socket
  assert.equal(sent[0].session.audio.input.format.rate, 24000)
  live.setMic(true)
  receive('input_audio_buffer.speech_started')
  assert.equal(live.speaking, true)
  assert.equal(live.wantsFrame(), true)
  live.socket.bufferedAmount = 650000
  assert.equal(live.wantsFrame(), false)
  live.socket.bufferedAmount = 0
  live.audio(new Float32Array([0, 1, -1]))
  assert.equal(Buffer.from(sent.at(-1).audio, 'base64').length, 6)
  for (let n = 0; n < 8; n++) live.frame('image' + n)
  assert.equal(sent.filter((e) => e.type === 'conversation.item.delete').length, 5)
  receive('input_audio_buffer.committed')
  assert.equal(live.speaking, false)
  assert.equal(live.wantsFrame(), false)
  const count = sent.length
  live.frame('idle')
  assert.equal(sent.length, count)
  live.setMic(false)
  receive('input_audio_buffer.committed')
  assert.deepEqual(events, ['ready', 'barge', 'voice'])
  const c = new AbortController()
  const one = live.next({ config: {} }, 'a', c.signal)
  const old = sent.at(-1).response.metadata
  c.abort()
  await assert.rejects(one, { name: 'AbortError' })
  const two = live.next({ config: {} }, 'b', new AbortController().signal)
  const now = sent.at(-1).response.metadata
  const response = {
    status: 'completed',
    output: [
      {
        content: [{ type: 'output_text', text: '{"actions":[{"name":"done"}]}' }],
      },
    ],
  }
  receive('response.done', { ...response, metadata: old })
  assert.equal(live.pending.id, now.turn)
  receive('response.done', { ...response, metadata: now })
  assert.equal((await two)[0].name, 'done')
  live.close()
})

function speechSession(onStart) {
  const started = []
  const submitted = []
  const live = new Live(
    { realtimeKey: 'test' },
    {
      ready() {},
      bargeIn() {
        const token = Symbol('utterance')
        started.push(token)
        onStart?.(live)
        return token
      },
      voice: (token) => submitted.push(token),
    },
    Fake,
  )
  live.receive({ type: 'session.updated' })
  live.setMic(true)
  return {
    live,
    started,
    submitted,
    sent: live.socket.sent,
    start: (item_id, audio_start_ms) =>
      live.receive({ type: 'input_audio_buffer.speech_started', item_id, audio_start_ms }),
    commit: (item_id) => live.receive({ type: 'input_audio_buffer.committed', item_id }),
    cleared: () => live.receive({ type: 'input_audio_buffer.cleared' }),
  }
}

test('only the active VAD item commits its own token once, even across out-of-order events', () => {
  const { live, started, submitted, sent, start, commit } = speechSession()
  start('A', 0)
  start('A', 0)
  start('B', 930)
  start('older', 400)
  commit('A')
  commit('A')
  commit()
  assert.equal(live.speaking, true)
  assert.deepEqual(submitted, [])
  commit('B')
  commit('B')
  start('A', 0)
  start('B', 930)
  assert.equal(started.length, 2)
  assert.deepEqual(submitted, [started[1]])
  assert.deepEqual(sent, [{ type: 'conversation.item.delete', item_id: 'A' }])
  assert.equal(live.speaking, false)
  live.close()
})

test('stop blocks stale speech and raced commits until clear, then accepts the next utterance', () => {
  const { live, started, submitted, sent, start, commit, cleared } = speechSession()
  start('old')
  live.cancelUtterance()
  assert.equal(live.listening, true)
  assert.equal(live.wantsFrame(), false)
  assert.equal(sent.at(-1).type, 'input_audio_buffer.clear')
  start('in-flight')
  commit('in-flight')
  cleared()
  start('old')
  start('new')
  commit('old')
  commit('new')
  assert.equal(started.length, 2)
  assert.deepEqual(submitted, [started[1]])
  live.close()
})

test('muting during takeover and closing do not replay callbacks', () => {
  let first = true
  const { live, started, submitted, start, commit, cleared } = speechSession((instance) => {
    if (first) instance.setMic(false)
    first = false
  })
  start('muted')
  assert.equal(live.speaking, false)
  live.setMic(true)
  commit('muted')
  cleared()
  start('next')
  commit('next')
  start('abandoned')
  live.close()
  live.setMic(true)
  commit('abandoned')
  start('closed')
  assert.equal(live.listening, false)
  assert.equal(live.speaking, false)
  assert.equal(started.length, 3)
  assert.deepEqual(submitted, [started[1]])
})

test('a new utterance supersedes voice planning; consecutive clears each require acknowledgement', async () => {
  const { live, started, submitted, sent, start, commit, cleared } = speechSession()
  start('A', 0)
  commit('A')
  const pending = live.next({ config: {}, voice: true }, 'frame', new AbortController().signal)
  start('B', 500)
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(sent.at(-1).type, 'response.cancel')
  live.cancelUtterance()
  live.setMic(false)
  live.setMic(true)
  cleared()
  start('obsolete', 800)
  cleared()
  start('obsolete', 800)
  commit('obsolete')
  start('C', 1000)
  commit('C')
  assert.equal(started.length, 3)
  assert.deepEqual(submitted, [started[0], started[2]])
  live.close()
})

test('a cancelled speech plan cannot satisfy a later turn or submit without its current frame', async () => {
  const { live, sent, start, commit } = speechSession()
  start('old')
  commit('old')
  const signal = new AbortController().signal
  const old = live.next({ config: {}, voice: true }, 'first-frame', signal)
  const metadata = sent.at(-1).response.metadata
  live.cancelUtterance()
  assert.equal(sent.at(-1).type, 'response.cancel')
  await assert.rejects(old, { name: 'AbortError' })
  const count = sent.length
  live.socket.bufferedAmount = 700000
  assert.throws(() => live.next({ config: {} }, 'new-frame', signal), /拥塞/)
  assert.equal(sent.length, count)
  live.socket.bufferedAmount = 0
  const next = live.next({ config: {} }, 'new-frame', signal)
  const current = sent.at(-1).response.metadata
  live.receive({ type: 'response.done', response: { metadata, status: 'cancelled' } })
  assert.equal(live.pending.id, current.turn)
  live.close()
  await assert.rejects(next, /已关闭/)
})
