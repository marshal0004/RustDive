import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endpointSilence } from '../desktop/speech.mjs'
import { compareSpeech } from '../tools/benchmark-speech.mjs'

test('only explicit fast mode shortens trailing silence', () => {
  assert.equal(endpointSilence('fast'), 0.4)
  for (const mode of [undefined, 'normal', 'slow', 'unknown']) assert.equal(endpointSilence(mode), 0.55)
})

test('offline replay decodes each file once and compares PCM consumed at matching endpoints', () => {
  const decoded = []
  const created = []
  const report = compareSpeech(['first.wav', 'second.wav'], {
    decode(path) {
      decoded.push(path)
      return new Float32Array(path === 'first.wav' ? 640 : 1600).fill(1)
    },
    create(speed, onText) {
      created.push(speed)
      let silence = 0
      return {
        reset() {
          silence = 0
        },
        push(frame) {
          assert.equal(frame.length, 320)
          if (frame[0]) onText('点击', false)
          else if (++silence === (speed === 'fast' ? 20 : 28)) onText('点击', true)
        },
      }
    },
  })
  assert.deepEqual(decoded, ['first.wav', 'second.wav'])
  assert.deepEqual(created, ['normal', 'fast'])
  assert.deepEqual(
    report.initialization.map((r) => r.silenceMs),
    [550, 400],
  )
  assert.ok(report.initialization.every((r) => r.initMs >= 0))
  assert.equal(report.frameMs, 20)
  assert.equal(report.appendedSilenceMs, 2000)
  assert.deepEqual(report.files[0].normal.finals, [{ text: '点击', pcmSamples: 9600, pcmMs: 600 }])
  assert.deepEqual(report.files[1].fast.finals, [{ text: '点击', pcmSamples: 8000, pcmMs: 500 }])
  assert.deepEqual(
    report.files.map((r) => r.firstEndpointSavedPcmMs),
    [160, 160],
  )
})

test('missing, unfinished or split commands do not count as a speedup', () => {
  assert.throws(() => compareSpeech([]), /Usage/)
  for (const fast of [
    [],
    [['ab', false]],
    [
      ['a', true],
      ['b', true],
    ],
    [['xyz', true]],
  ]) {
    const {
      files: [file],
    } = compareSpeech(['test.wav'], {
      decode: () => new Float32Array([1]),
      create(speed, onText) {
        return {
          push(frame) {
            if (frame[0]) for (const event of speed === 'fast' ? fast : [['ab', true]]) onText(...event)
          },
        }
      },
    })
    assert.equal(file.matched, false)
    assert.equal(file.firstEndpointSavedPcmMs, null)
  }
})
