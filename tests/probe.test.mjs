import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { probeConnection } from '../desktop/probe.mjs'

const draft = {
  provider: 'proxy',
  token: 'mock-new-secret',
  baseUrl: 'https://service.invalid/custom/v1',
  model: 'example-vision',
  alternate: 'another-model',
  instructions: 'private text',
  screenshot: 'private picture',
  persist: true,
}
const response = {
  status: 'completed',
  output: [{ type: 'message', content: [{ type: 'output_text', text: 'OK' }] }],
}
const chat = { choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] }

test('a probe uses only the selected model, fixed text and draft credentials', async () => {
  for (const [provider, model, url, reply] of [
    ['deepseek', 'deepseek-flash', 'https://api.deepseek.com/chat/completions', chat],
    ['openai', 'example-vision', 'https://api.openai.com/v1/responses', response],
    ['proxy', draft.model, 'https://service.invalid/custom/v1/responses', response],
    ['proxy', 'deepseek-v4.1-flash', 'https://service.invalid/custom/v1/chat/completions', chat],
  ]) {
    const requests = []
    const send = async (target, init) => {
      requests.push([target.href, init])
      return Response.json(reply)
    }
    const input = { ...draft, provider, model: provider === 'deepseek' ? 'ignored' : model }
    const before = structuredClone(input)
    assert.equal(await probeConnection(input, { send }), 'text')
    assert.deepEqual(input, before)
    assert.equal(requests.length, 1)
    const [[endpoint, init]] = requests
    assert.equal(endpoint, url)
    assert.equal(init.redirect, 'error')
    assert.equal(init.headers.Authorization, 'Bearer ' + draft.token)
    assert.doesNotMatch(init.body, /private|secret|another-model|audio|image|screenshot/)
    const body = JSON.parse(init.body)
    assert.equal(body.model, model)
    assert.equal(body.messages?.[0].content ?? body.input, 'Reply with OK.')
  }
})

test('invalid drafts never fall back to the active service or send a request', async () => {
  let calls = 0
  for (const fields of [
    { baseUrl: 'http://service.invalid' },
    { baseUrl: 'https://user:secret@service.invalid' },
    { token: '' },
    { token: 'line\nbreak' },
    { model: 'bad id' },
  ]) {
    await assert.rejects(probeConnection({ ...draft, ...fields }, { send: () => calls++ }), /valid|HTTPS/)
  }
  assert.equal(calls, 0)
})

test('test replies cannot echo credentials, redirects, server messages or unbounded data', async () => {
  for (const [status, result] of [
    [403, 'access'],
    [401, 'access'],
    [402, 'quota'],
    [429, 'quota'],
    [404, 'model'],
    [307, 'model'],
    [503, 'service'],
    [200, 'invalid'],
  ]) {
    const send = async () => new Response(draft.token, { status })
    assert.equal(await probeConnection(draft, { send }), result)
  }
  for (const value of [{}, { ...response, status: 'failed' }, { ...response, large: '.'.repeat(65537) }])
    assert.equal(await probeConnection(draft, { send: async () => Response.json(value) }), 'invalid')
  const send = async () => {
    throw Error(draft.token)
  }
  assert.equal(await probeConnection(draft, { send }), 'network')
})

test('a slow HTTP request is aborted', async () => {
  const send = (_, { signal }) =>
    new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(Error('timeout')), { once: true }),
    )
  assert.equal(await probeConnection(draft, { send, timeout: 10 }), 'timeout')
})

test('Gemini test waits for setupComplete, closes on every path and sends no media', async () => {
  for (const [event, result] of [
    [{ setupComplete: {} }, 'live'],
    [{ error: draft.token }, 'liveError'],
    [null, 'timeout'],
  ]) {
    let socket
    class Fake extends EventEmitter {
      readyState = 1
      sent = []
      constructor(url, options) {
        super()
        socket = this
        this.url = url
        this.options = options
        queueMicrotask(() => {
          this.emit('open')
          if (event) this.emit('message', Buffer.from(JSON.stringify(event)))
        })
      }
      send(data) {
        this.sent.push(JSON.parse(data))
      }
      close() {
        this.readyState = 3
        this.emit('close')
      }
    }
    const input = { ...draft, provider: 'gemini' }
    assert.equal(await probeConnection(input, { Socket: Fake, timeout: 30 }), result)
    assert.equal(socket.readyState, 3)
    assert.equal(new URL(socket.url).origin, 'wss://generativelanguage.googleapis.com')
    assert.equal(socket.options.followRedirects, false)
    assert.equal(socket.options.headers['x-goog-api-key'], draft.token)
    assert.equal(socket.sent.length, 1)
    assert.deepEqual(Object.keys(socket.sent[0]), ['setup'])
    assert.equal(socket.sent[0].setup.model, 'models/gemini-4-live')
    assert.doesNotMatch(JSON.stringify(socket.sent), /private picture|private text|mock-new-secret/)
  }
})
