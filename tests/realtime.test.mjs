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
