import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  MIRROR_PREFIXES,
  downloadVoiceArchive,
  probeSource,
  rankSources,
  voiceArchiveUrl,
  voiceSources,
} from '../tools/voice-download.mjs'

const payload = Buffer.from('speech-pack-payload')
const modelUrl = voiceArchiveUrl('example-model.tar.bz2')

function rangeOf(headers) {
  const match = /^bytes=(\d+)-(\d+)$/.exec(headers?.range ?? headers?.Range ?? '')
  return match ? { start: Number(match[1]), end: Number(match[2]) } : null
}

function respond(body, init) {
  const range = rangeOf(init.headers)
  if (range) {
    const end = Math.min(range.end, body.length - 1)
    const part = body.subarray(range.start, end + 1)
    return new Response(part, {
      status: 206,
      headers: {
        'content-range': `bytes ${range.start}-${end}/${body.length}`,
        'content-length': String(part.length),
      },
    })
  }
  return new Response(body, { status: 200, headers: { 'content-length': String(body.length) } })
}

test('voiceSources lists direct GitHub plus HTTPS mirrors and allows overrides', () => {
  const defaults = voiceSources(modelUrl, {})
  assert.equal(defaults[0].id, 'direct')
  assert.deepEqual(
    defaults.slice(1).map((source) => source.url),
    MIRROR_PREFIXES.map((prefix) => prefix + modelUrl),
  )

  const configured = voiceSources(modelUrl, {
    SKYDIVE_GITHUB_MIRRORS: 'https://a.example, https://b.example/path/, http://insecure.example',
  })
  assert.deepEqual(
    configured.map((source) => source.url),
    [modelUrl, 'https://a.example/' + modelUrl, 'https://b.example/path/' + modelUrl],
  )

  const custom = voiceSources(modelUrl, { SKYDIVE_VOICE_URL: 'https://downloads.example/pack.tar.bz2' })
  assert.deepEqual(custom, [
    { id: 'custom', label: 'downloads.example', url: 'https://downloads.example/pack.tar.bz2' },
  ])
  assert.throws(
    () => voiceSources(modelUrl, { SKYDIVE_VOICE_URL: 'http://downloads.example/pack.tar.bz2' }),
    /HTTPS/,
  )
})

test('rankSources prefers a fast direct route and otherwise the fastest reachable mirror', () => {
  const probe = (id, bytesPerSecond, ok = true) => ({
    id,
    label: id,
    url: id,
    ok,
    bytes: ok ? 1024 : 0,
    bytesPerSecond,
  })

  assert.deepEqual(
    rankSources([probe('mirror', 5e6), probe('direct', 2e6)]).map((item) => item.id),
    ['direct', 'mirror'],
  )
  assert.deepEqual(
    rankSources([probe('mirror', 5e6), probe('direct', 200e3)]).map((item) => item.id),
    ['mirror', 'direct'],
  )
  assert.deepEqual(
    rankSources([probe('mirror-b', 1e6), probe('mirror-a', 3e6), probe('direct', 0, false)]).map(
      (item) => item.id,
    ),
    ['mirror-a', 'mirror-b'],
  )
  assert.deepEqual(rankSources([]), [])
})

test('probeSource reads a bounded ranged sample and learns the total size', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return respond(payload, init)
  }
  const source = { id: 'mirror', label: 'mirror.example', url: 'https://mirror.example/file' }
  const probe = await probeSource(source, { fetchImpl, sampleBytes: 4, timeoutMs: 1000 })

  assert.equal(probe.ok, true)
  assert.equal(probe.bytes, 4)
  assert.equal(probe.total, payload.length)
  assert.ok(Number.isFinite(probe.bytesPerSecond) && probe.bytesPerSecond > 0)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].init.headers.range, 'bytes=0-3')
  assert.equal(calls[0].init.redirect, 'follow')
  assert.match(calls[0].init.headers['user-agent'], /open-skydive/)

  await assert.rejects(
    probeSource(source, {
      fetchImpl: async () => new Response('busy', { status: 503 }),
      sampleBytes: 4,
      timeoutMs: 1000,
    }),
    /HTTP 503/,
  )
})

test('downloadVoiceArchive uses a mirror when GitHub is unreachable', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'skydive-voice-'))
  const file = join(directory, 'speech.tar.bz2')
  const mirrorUrl = 'https://mirror.example/' + modelUrl
  const requested = []
  const fetchImpl = async (url, init) => {
    requested.push(url)
    if (url === mirrorUrl) return respond(payload, init)
    throw Error('blocked')
  }
  try {
    const progress = []
    const logs = []
    const source = await downloadVoiceArchive({
      url: modelUrl,
      file,
      env: { SKYDIVE_GITHUB_MIRRORS: 'https://mirror.example/' },
      fetchImpl,
      log: (line) => logs.push(line),
      onProgress: (received, total) => progress.push([received, total]),
      probeTimeoutMs: 500,
    })

    assert.equal(source.id, 'mirror.example')
    assert.deepEqual(readFileSync(file), payload)
    assert.deepEqual(progress.at(-1), [payload.length, payload.length])
    assert.ok(requested.includes(modelUrl))
    assert.ok(logs.some((line) => line.includes('mirror.example')))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('downloadVoiceArchive retries the next source when a mirror fails mid-download', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'skydive-voice-'))
  const file = join(directory, 'speech.tar.bz2')
  const fastUrl = 'https://fast.example/' + modelUrl
  const slowUrl = 'https://slow.example/' + modelUrl
  const fetchImpl = async (url, init) => {
    if (url === fastUrl) {
      if (rangeOf(init.headers)) return respond(payload, init)
      return new Response('busy', { status: 503 })
    }
    if (url === slowUrl) {
      if (rangeOf(init.headers)) await new Promise((resolve) => setTimeout(resolve, 30))
      return respond(payload, init)
    }
    throw Error('blocked')
  }
  try {
    const logs = []
    const source = await downloadVoiceArchive({
      url: modelUrl,
      file,
      env: { SKYDIVE_GITHUB_MIRRORS: 'https://slow.example/,https://fast.example/' },
      fetchImpl,
      log: (line) => logs.push(line),
      probeTimeoutMs: 1000,
    })

    assert.equal(source.id, 'slow.example')
    assert.deepEqual(readFileSync(file), payload)
    assert.ok(logs.some((line) => line.includes('下载失败（fast.example）')))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('downloadVoiceArchive rejects an incomplete response and an unreachable network', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'skydive-voice-'))
  const file = join(directory, 'speech.tar.bz2')
  try {
    await assert.rejects(
      downloadVoiceArchive({
        url: modelUrl,
        file,
        env: { SKYDIVE_GITHUB_MIRRORS: 'https://short.example/' },
        fetchImpl: async (url, init) => {
          if (!rangeOf(init.headers)) {
            return new Response(payload, { status: 200, headers: { 'content-length': '999' } })
          }
          return respond(payload, init)
        },
        log: () => {},
        probeTimeoutMs: 500,
      }),
      /下载不完整/,
    )
    await assert.rejects(
      downloadVoiceArchive({
        url: modelUrl,
        file,
        env: { SKYDIVE_GITHUB_MIRRORS: 'https://offline.example/' },
        fetchImpl: async () => {
          throw Error('offline')
        },
        log: () => {},
        probeTimeoutMs: 200,
      }),
      /无法连接 GitHub 或镜像/,
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
