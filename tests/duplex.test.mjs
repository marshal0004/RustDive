import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { SpeechTurns, FrameSampler } from '../desktop/duplex.mjs'

function setup() {
  const events = []
  const turns = new SpeechTurns({
    preview: { partial: (text) => events.push(text), cancel: () => events.push('clear') },
    takeover: () => events.push('takeover'),
    transcript: () => {},
    submit: (text) => events.push('submit ' + text),
    stop: () => events.push('stop'),
    timing: () => {},
  })
  return { events, turns }
}

test('a revised command owns preview and commit, including a late withdrawal', () => {
  const { turns, events } = setup()
  const old = turns.begin()
  turns.partial('click no', old)
  const current = turns.begin()
  turns.partial('click yes', current)
  turns.finish(old, 'no')
  turns.finish(current, 'yes')
  turns.finish(current, 'yes')
  turns.partial('stale', current)
  turns.cancel(old)
  turns.cancel(current)
  turns.cancel(current)
  assert.deepEqual(events, [
    'takeover',
    'click no',
    'clear',
    'takeover',
    'click yes',
    'clear',
    'submit yes',
    'clear',
    'stop',
  ])
})

test('a speculative decoder cannot submit or overwrite a provider transcript', () => {
  const { turns, events } = setup()
  let emit
  const turn = turns.begin({ start: (cb) => (emit = cb), stop: () => events.push('stop hints') })
  emit('local', true)
  turns.partial('provider', turn)
  emit('late', true)
  turns.finish(turn, 'confirmed')
  assert.deepEqual(events, ['takeover', 'local', 'stop hints', 'provider', 'clear', 'submit confirmed'])
})

test('stop or manual takeover invalidates both buffered and committed speech', () => {
  const { turns, events } = setup()
  const old = turns.begin()
  turns.reset()
  turns.finish(old, 'late voice')
  const next = turns.begin()
  turns.finish(next, 'ok')
  turns.reset()
  turns.cancel(next)
  assert.deepEqual(events, ['takeover', 'clear', 'takeover', 'clear', 'submit ok', 'clear'])
})

test('frame sampler does not queue captures or forward stale frames, errors, or focus changes', async () => {
  const sampler = new FrameSampler()
  const sent = []
  let captures = 0,
    focus = 1,
    active = true
  const first = Promise.withResolvers()
  const sample = (result) =>
    sampler.sample({
      wants: () => active,
      focus: () => focus,
      capture: () => {
        captures++
        return result
      },
      deliver: (frame) => sent.push(frame),
      fault: () => sent.push('fault'),
    })
  const old = sample(first.promise)
  await sample('backlogged')
  assert.equal(captures, 1)
  sampler.cancel()
  await sample('new')
  first.reject(Error('obsolete'))
  await old
  const changing = sample('wrong window')
  focus++
  await changing
  const pending = sample('paused')
  active = false
  await pending
  active = true
  await sample(Promise.reject(Error('capture')))
  assert.deepEqual(sent, ['new', 'fault'])
})

test('10 ms audio packets preserve every sample across audio render quanta', () => {
  const script = readFileSync(new URL('../ui/audio-worklet.js', import.meta.url), 'utf8')
  for (const sampleRate of [16000, 24000]) {
    let worklet
    const packets = []
    runInNewContext(script, {
      AudioWorkletProcessor: class {},
      sampleRate,
      registerProcessor: (_, Processor) => {
        worklet = new Processor()
      },
    })
    worklet.port = { postMessage: (chunk) => packets.push([...chunk]) }
    const input = Float32Array.from({ length: sampleRate / 5 }, (_, i) => i)
    for (let i = 0; i < input.length; i += 128) worklet.process([[input.subarray(i, i + 128)]])
    assert.equal(packets.length, 20)
    assert.ok(packets.every((packet) => packet.length === sampleRate / 100))
    assert.deepEqual(packets.flat(), [...input])
  }
})
