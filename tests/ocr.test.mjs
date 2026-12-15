import test from 'node:test'
import assert from 'node:assert/strict'
import { readBoxes } from '../desktop/ocr.mjs'
import { resolveTextActions, textPlan } from '../desktop/text-model.mjs'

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
