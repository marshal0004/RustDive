import test from 'node:test'
import assert from 'node:assert/strict'
import { planDeepSeek } from '../desktop/deepseek-vision.mjs'
import { instructions } from '../desktop/vision.mjs'
import { Activity } from '../src/activity.mjs'

const config = {
  deepseekKey: 'vision-only',
  token: 'proxy-only',
  geminiKey: 'gemini-only',
  responses: new URL('https://proxy.invalid/v1/responses'),
}
const task = { config: {}, goal: '点击保存', history: [], memory: [], rounds: 1 }
const image = 'data:image/jpeg;base64,AAAA'
const signal = new AbortController().signal
const actions = [{ name: 'click', x: 400, y: 720, review: '请确认保存' }]
const reply = (content = JSON.stringify({ actions }), finish_reason = 'stop') =>
  Response.json({
    choices: [{ finish_reason, message: { content } }],
    usage: { prompt_tokens: 120, completion_tokens: 35 },
  })

test('official DeepSeek vision uses its own credential, the shared prompt and normalized coordinates', async () => {
  const activity = new Activity()
  const controls = { star: { x: 543, y: 320 } }
  let request
  const plan = await planDeepSeek(
    config,
    { ...task, activity, controls },
    image,
    signal,
    async (url, opts) => {
      request = { url, ...opts }
      return reply()
    },
  )
  assert.equal(request.url, 'https://api.deepseek.com/chat/completions')
  assert.equal(request.method, 'POST')
  assert.equal(request.redirect, 'error')
  assert.equal(request.headers.Authorization, 'Bearer vision-only')
  assert.doesNotMatch(request.body, /proxy-only|gemini-only|vision-only/)
  const body = JSON.parse(request.body)
  assert.equal(body.model, 'deepseek-flash')
  assert.equal(body.thinking.type, 'disabled')
  assert.equal(body.response_format.type, 'json_object')
  assert.deepEqual(body.messages[0], { role: 'system', content: instructions })
  const [text, frame] = body.messages[1].content
  assert.equal(text.type, 'text')
  assert.equal(JSON.parse(text.text).currentRequest, task.goal)
  assert.deepEqual(JSON.parse(text.text).practiceCanvasControls, controls)
  assert.deepEqual(frame, { type: 'image_url', image_url: { url: image, detail: 'original' } })
  assert.deepEqual(plan, actions)
  assert.deepEqual(activity.report().tokens, { input: 120, output: 35, total: 155 })
})

test('no request without an independent key, local image and active task', async () => {
  let calls = 0
  const send = async () => calls++
  await assert.rejects(planDeepSeek({ ...config, deepseekKey: ' ' }, task, image, signal, send), /密钥/)
  await assert.rejects(planDeepSeek(config, task, 'https://example.invalid', signal, send), /截图/)
  await assert.rejects(planDeepSeek(config, task, image, AbortSignal.abort(), send), { name: 'AbortError' })
  assert.equal(calls, 0)
})

test('incomplete, empty and invalid plans are never accepted as actions', async () => {
  const run = (content, finish) =>
    planDeepSeek(config, task, image, signal, async () => reply(content, finish))
  await assert.rejects(run(undefined, 'length'), /没有完成/)
  await assert.rejects(run('  '), /没有完成/)
  await assert.rejects(run('{"actions":[{"name":"click","x":1001,"y":0}]}'), /超出范围/)
  await assert.rejects(run('{"actions":[{"name":"unknown"}]}'), /未知/)
})

test('connection and HTTP errors do not disclose provider or transport details or retry', async () => {
  let calls = 0
  await assert.rejects(
    planDeepSeek(config, task, image, signal, async () => {
      calls++
      return new Response('private frame', { status: 403 })
    }),
    (e) => e.message.includes('403') && !e.message.includes('private frame'),
  )
  assert.equal(calls, 1)
  await assert.rejects(
    planDeepSeek(config, task, image, signal, async () => {
      throw Error('vision-only')
    }),
    (e) => e.message.includes('连接失败') && !e.message.includes('vision-only'),
  )
})

test('a late response cannot act after the user takes over', async () => {
  const controller = new AbortController()
  await assert.rejects(
    planDeepSeek(config, task, image, controller.signal, async () => {
      controller.abort()
      return reply()
    }),
    { name: 'AbortError' },
  )
})
