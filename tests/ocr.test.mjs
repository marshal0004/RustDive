import test from 'node:test'
import assert from 'node:assert/strict'
import { readBoxes, mergeBoxes } from '../desktop/ocr.mjs'
import { screenRows, resolveTextActions, textPlan } from '../desktop/text-model.mjs'

const sample =
  '1\t1\t0\t0\t0\t0\t0\t0\t800\t560\t-1\t\n5\t1\t4\t1\t1\t1\t168\t362\t39\t13\t97\tSave\n5\t1\t4\t1\t1\t2\t214\t363\t33\t12\t97\tnote'
test('OCR groups adjacent words and scales to the model viewport', () => {
  assert.deepEqual(readBoxes(sample), [{ text: 'Save note', x: 259, y: 658, width: 99, height: 23 }])
  assert.throws(() => readBoxes(''))
})
test('resolved references stay bound to the observed controls', () => {
  const targets = { t0: readBoxes(sample)[0] }
  const raw = JSON.stringify({ actions: [{ name: 'click', target: 't0', x: 900, y: 900 }] })
  assert.deepEqual(resolveTextActions(raw, targets), [{ name: 'click', x: 259, y: 658 }])
  assert.throws(() => resolveTextActions(raw, {}))
})
test('text planner sends labels only and never attaches a screen', async () => {
  const actions = await textPlan(
    { responses: 'https://example.invalid/v1/responses', token: 'test', model: 'deepseek-v4.1-flash' },
    { goal: 'Save note', config: {}, memory: [], history: [] },
    readBoxes(sample),
    new AbortController().signal,
    async (url, options) => {
      assert.equal(url.pathname, '/v1/chat/completions')
      assert.equal(options.body.includes('image_url'), false)
      return Response.json({
        choices: [{ message: { content: '{"actions":[{"name":"click","target":"t0"}]}' } }],
      })
    },
  )
  assert.equal(actions[0].x, 259)
})

test('a second layout pass fills gaps without duplicating or merging existing targets', async () => {
  const [first] = readBoxes(sample)
  const next = { ...first, y: 860 }
  const combined = mergeBoxes([first], [{ ...first, x: first.x + 3 }, next])
  assert.deepEqual(combined, [first, next])
})

test('a truncated response is never acted on and one bounded retry counts both requests', async () => {
  const { Activity } = await import('../src/activity.mjs')
  const activity = new Activity()
  const config = {
    responses: 'https://example.invalid/v1/responses',
    token: 'test',
    model: 'deepseek-v4.1-flash',
  }
  const task = { activity, goal: 'hello', config: {}, memory: [], history: [] }
  const attempts = []
  const answer = (reason) =>
    Response.json({
      usage: { prompt_tokens: 30, completion_tokens: 5 },
      choices: [
        {
          finish_reason: reason,
          message: {
            content: JSON.stringify({
              actions: [reason === 'length' ? { name: 'click', x: 45, y: 70 } : { name: 'done', text: 'OK' }],
            }),
          },
        },
      ],
    })
  const actions = await textPlan(config, task, [], new AbortController().signal, async (_url, options) => {
    attempts.push(JSON.parse(options.body).max_tokens)
    return answer(attempts.length === 1 ? 'length' : 'stop')
  })
  assert.deepEqual(attempts, [1400, 2800])
  assert.deepEqual(actions, [{ name: 'done', text: 'OK' }])
  assert.deepEqual(activity.report().tokens, { input: 60, output: 10, total: 70 })
  const failed = new Activity()
  await assert.rejects(
    textPlan(config, { ...task, activity: failed }, [], new AbortController().signal, async () =>
      answer('length'),
    ),
    /output limit/,
  )
  assert.equal(failed.report().requests.length, 2)
  const cancelled = new AbortController()
  let count = 0
  await assert.rejects(
    textPlan(config, task, [], cancelled.signal, async () => {
      count++
      cancelled.abort()
      return answer('length')
    }),
    { name: 'AbortError' },
  )
  assert.equal(count, 1)
})

test('row layout keeps stable IDs and places columns in visual order', async () => {
  const box = { width: 30, height: 18 }
  assert.deepEqual(
    screenRows({
      t0: { ...box, text: '$40', x: 200, y: 101 },
      t1: { ...box, text: 'North', x: 100, y: 103 },
      t2: { ...box, text: 'West', x: 100, y: 125 },
    }),
    [
      [
        ['t1', 'North', 100, 103],
        ['t0', '$40', 200, 101],
      ],
      [['t2', 'West', 100, 125]],
    ],
  )
})

test('text planner accepts end_turn, cancels failed streams, and rejects empty payloads', async () => {
  const config = {
    responses: 'https://example.invalid/v1/responses',
    token: 'test',
    model: 'deepseek-v4.1-flash',
  }
  const task = { goal: 'Finish', config: {}, memory: [], history: [] }

  const actions = await textPlan(config, task, [], new AbortController().signal, async () =>
    Response.json({
      choices: [
        { finish_reason: 'end_turn', message: { content: '{"actions":[{"name":"done","text":"OK"}]}' } },
      ],
    }),
  )
  assert.deepEqual(actions, [{ name: 'done', text: 'OK' }])

  let cancelled = false
  await assert.rejects(
    textPlan(config, task, [], new AbortController().signal, async () => ({
      ok: false,
      status: 502,
      body: {
        cancel() {
          cancelled = true
        },
      },
    })),
    /Text model HTTP 502/,
  )
  assert.equal(cancelled, true)

  for (const reply of [
    () => new Response('not json', { status: 200 }),
    () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: '   ' } }] }),
  ]) {
    await assert.rejects(textPlan(config, task, [], new AbortController().signal, reply), /Incomplete model/)
  }
})

test('OCR TSV parser ignores malformed rows with non-finite or negative coordinates', () => {
  const malformed =
    sample +
    '\n5\t1\t4\t1\t2\t1\tbad\t10\t20\t12\t95\tIgnored\n5\t1\t4\t1\t3\t1\t-5\t10\t20\t12\t95\tNegative'
  assert.deepEqual(readBoxes(malformed), [{ text: 'Save note', x: 259, y: 658, width: 99, height: 23 }])
})
