import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../desktop/config.mjs'
import { infer } from '../desktop/vision.mjs'
import { defaults } from '../src/session.mjs'

const task = { goal: 'show me', config: defaults, history: [], memory: [], rounds: 1 }
const config = loadConfig('/no-such-env', {
  BASE_URL: 'http://localhost:6000/v1/',
  AUTH_TOKEN: 'proxy-only',
  OPENAI_API_KEY: 'other-key',
})

test('provider URLs, store policy and separate credentials', async () => {
  const result = await infer(
    config,
    task,
    'data:image/jpeg;base64,AAAA',
    new AbortController().signal,
    async (url, options) => {
      assert.equal(url.href, 'http://localhost:6000/v1/responses')
      assert.equal(options.headers.Authorization, 'Bearer proxy-only')
      assert.equal(options.redirect, 'error')
      assert.equal(JSON.parse(options.body).store, false)
      assert.equal(options.body.includes('other-key'), false)
      const text = JSON.stringify({ actions: [{ name: 'done', text: 'OK' }] })
      return Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
      })
    },
  )
  assert.equal(config.realtimeKey, 'other-key')
  assert.equal(result[0].text, 'OK')
})
test('HTTP errors do not leak the server body', async () => {
  await assert.rejects(
    infer(
      config,
      task,
      '',
      new AbortController().signal,
      async () => new Response('proxy-only', { status: 401 }),
    ),
    (e) => e.message.includes('401') && !e.message.includes('proxy-only'),
  )
  assert.equal(
    loadConfig('/missing', { BASE_URL: 'https://proxy.invalid', OPENAI_API_KEY: 'other-key' }).token,
    undefined,
  )
})
