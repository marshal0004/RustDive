import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { readActionStream } from '../desktop/action-stream.mjs'

const { signal } = new AbortController()
const click = { name: 'click', x: 400, y: 700 }
const type = { name: 'type', text: '松林 } ] “笔记”' }
const select = { name: 'key', key: 'primary+a' }
const json = (...actions) => JSON.stringify({ actions })
const chat = (content) => ({ choices: [{ delta: { content } }] })
const stop = { choices: [{ finish_reason: 'stop' }] }
const end = 'data: [DONE]\n\n'
const event = (data) => 'data: ' + JSON.stringify(data) + '\n\n'

function stream() {
  let sink, cancelled = false
  const response = new Response(new ReadableStream({
    start(controller) { sink = controller },
    cancel() { cancelled = true },
  }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } })
  const encoder = new TextEncoder()
  return {
    response,
    push: (data) => sink.enqueue(encoder.encode(data)),
    split: (data) => {
      for (const byte of encoder.encode(data)) sink.enqueue(Uint8Array.of(byte))
    },
    close: () => sink.close(),
    get cancelled() { return cancelled },
  }
}

test('split SSE events and UTF-8 preserve a click, select-all and type as one proposal', async () => {
  const wire = stream()
  const pending = readActionStream(wire.response, 'chat', signal)
  let resolved = false
  pending.then(() => { resolved = true })
  const body = json(click, select, type)
  const boundary = body.indexOf('},{') + 2
  wire.split(': ping\r\n\r\ndata: {"choices":\r\ndata: ' +
    JSON.stringify(chat(body.slice(0, boundary)).choices) + '}\r\n\r\n')
  await flush()
  assert.equal(resolved, false)
  wire.split(event(chat(body.slice(boundary))).replaceAll('\n', '\r\n'))
  assert.deepEqual((await pending).actions, [click, select, type])
  assert.equal(wire.cancelled, true)
})

for (const [name, events] of [
  ['Responses', (value) => [{ type: 'response.output_text.delta', delta: value }]],
  ['Anthropic', (value) => [
    { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: json({ name: 'type', text: 'ignore' }) } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: value } },
  ]],
]) {
  test(name + ' extracts a complete early action from output text only', async () => {
    const wire = stream()
    const pending = readActionStream(wire.response, name.toLowerCase(), signal)
    for (const item of events(json(click))) wire.push(event(item))
    assert.deepEqual((await pending).actions, [click])
    assert.equal(wire.cancelled, true)
  })
}

test('completion text waits for the provider terminal event and retains usage', async () => {
  const done = { name: 'done', text: 'The draft is saved.' }
  const wire = stream()
  const pending = readActionStream(wire.response, 'chat', signal)
  let resolved = false
  pending.then(() => { resolved = true })
  wire.push(event(chat(json(done))))
  await flush()
  assert.equal(resolved, false)
  const usage = { prompt_tokens: 7, completion_tokens: 12 }
  wire.push(event(stop) + event({ choices: [], usage }) + end)
  assert.deepEqual(await pending, { actions: [done], usage })
})

test('a streamed canvas control ID resolves against the supplied observation', async () => {
  const wire = stream()
  const pending = readActionStream(wire.response, 'chat', signal, { dusk: click })
  wire.push(event(chat(json({ name: 'click', target: 'dusk', x: 99, y: 99 }))))
  assert.deepEqual((await pending).actions, [click])
})

test('an unknown canvas target never executes model-supplied fallback coordinates', async () => {
  const wire = stream()
  const pending = readActionStream(wire.response, 'chat', signal, { dusk: click })
  wire.push(event(chat(json({ ...click, target: 'constructor' }))) + event(stop) + end)
  await assert.rejects(pending, /没有完成流式响应/)
})

test('plans outside the early interaction format still use the complete-response path', async () => {
  const wire = stream()
  const pending = readActionStream(wire.response, 'chat', signal)
  let resolved = false
  pending.then(() => { resolved = true })
  wire.push(event(chat(json(click, { ...click, x: 500 }))))
  await flush()
  assert.equal(resolved, false)
  wire.push((event(stop) + end).replaceAll('\n', '\r'))
  wire.close()
  assert.deepEqual((await pending).actions, [click, { ...click, x: 500 }])
})

for (const [name, output] of [
  ['truncated event', event(chat(json(click))).trimEnd()],
  ['truncated action', event(chat('{"actions":[')) + event(stop) + end],
  ['missing terminal status', event(chat(json({ name: 'done', text: 'Saved.' }))) + end],
  ['malformed event', 'data: not-json\n\n'],
  ['invalid coordinate', event(chat(json({ ...click, x: 1001 }))) + event(stop) + end],
  ['filter in the same chunk as an action', event({ choices: [{ finish_reason: 'content_filter', delta: { content: json(click) } }] })],
  ['provider error before the final action', event(chat('{"actions":[')) + event({ error: { message: 'internal contents' } })],
]) {
  test('stream fails closed on ' + name, async () => {
    const wire = stream()
    const pending = readActionStream(wire.response, 'chat', signal)
    wire.push(output)
    wire.close()
    await assert.rejects(pending, /没有完成流式响应/)
  })
}

test('superseding a request cancels a blocked stream read', async () => {
  const wire = stream()
  const controller = new AbortController()
  const pending = readActionStream(wire.response, 'chat', controller.signal)
  wire.push(event(chat('{"actions":[')))
  await flush()
  controller.abort(Error('revision'))
  await assert.rejects(pending, /revision/)
  assert.equal(wire.cancelled, true)
})
