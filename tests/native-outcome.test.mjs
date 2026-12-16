import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { planWithGoalCheck, requiresSave } from '../desktop/goal-check.mjs'

const done = [{ name: 'done', text: 'Palette and title updated.' }]
const next = [{ name: 'click', x: 800, y: 125 }]
const effect = 'The Sunset palette is selected.'
const task = {
  goal: 'Select Sunset and change the title.',
  history: [{ name: 'click', x: 130, y: 125 }],
  canVerifyGoal: () => true,
}
const complete = { choice: 'complete', probability: 0.99 }
const incomplete = { choice: 'incomplete', probability: 0.99 }

function observe({ step = Promise.resolve('applied'), decide = async () => complete, ...options } = {}) {
  return planWithGoalCheck({
    task,
    signal: new AbortController().signal,
    image: 'frame',
    visibleState: { theme: 'Sunset' },
    outcome: { step, effect },
    plan: async () => done,
    verifier: { name: 'Valen', decide },
    ...options,
  })
}

test('a fast planner completion waits for a late incomplete goal and gets one corrective plan', async () => {
  const goal = Promise.withResolvers()
  const feedback = []
  const result = observe({
    decide: () => goal.promise,
    plan: async (_signal, advice) => {
      feedback.push(advice)
      return advice ? next : done
    },
  })
  await flush()
  assert.deepEqual(feedback, [undefined])
  goal.resolve(incomplete)
  assert.deepEqual(await result, next)
  assert.deepEqual(feedback, [undefined, { result: 'incomplete' }])
})

test('a fast complete goal cannot override a later failed step, even when the planner also claims success', async () => {
  const step = Promise.withResolvers()
  const feedback = []
  const result = observe({
    step: step.promise,
    plan: async (_signal, advice) => {
      feedback.push(advice)
      return done
    },
  })
  await flush()
  step.resolve('not_applied')
  await assert.rejects(result, /无法确认/)
  assert.deepEqual(feedback, [undefined, { result: 'not_applied', expectedEffect: effect }])
})

test('a failed step blocks the fast goal fallback when the planner fails', async () => {
  const failure = Error('planner unavailable')
  await assert.rejects(observe({
    step: Promise.resolve('not_applied'),
    plan: async () => { throw failure },
  }), failure)
})

test('a verified goal can cancel a slow planner once the pending step agrees', async () => {
  const step = Promise.withResolvers()
  let pending
  const result = observe({
    step: step.promise,
    plan: (signal) => {
      pending = signal
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    },
  })
  await flush()
  assert.equal(pending.aborted, false)
  step.resolve('applied')
  assert.match((await result)[0].text, /Valen/)
  assert.equal(pending.aborted, true)
})

test('a valid next action does not wait on goal verification', async () => {
  let check
  const result = await observe({
    plan: async () => next,
    decide: (_evidence, signal) => {
      check = signal
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    },
  })
  assert.deepEqual(result, next)
  assert.equal(check.aborted, true)
})

test('an unverified native outcome, even after a wait, cannot end the task successfully', async () => {
  for (const decide of [
    async () => ({ choice: 'unknown', probability: 0.99 }),
    async () => ({ choice: 'complete', probability: 0.94 }),
    async () => { throw new DOMException('Timed out', 'TimeoutError') },
  ]) {
    await assert.rejects(observe({
      decide,
      plan: async () => [{ name: 'wait', ms: 100 }, ...done],
    }), /无法确认/)
  }
  await assert.rejects(observe({ task: { ...task, canVerifyGoal: () => false } }), /无法确认/)
  await assert.rejects(observe({
    task: { ...task, goal: 'Save the draft' },
    visibleState: { ocrRows: [['Save draft'], ['Draft not saved']] },
  }), /无法确认/)
  assert.equal(requiresSave({ originalRequest: '保存草稿', revisions: ['只填内容，先别保存'] }), false)
})

test('no-input answers and the optional OCR verifier still allow the planner to respond', async () => {
  const answer = [{ name: 'done', text: 'Sunset is selected.' }]
  const question = { goal: 'Which palette is selected?', history: [], canVerifyGoal: () => false }
  assert.deepEqual(await observe({ outcome: undefined, task: question, plan: async () => answer }), answer)
  assert.deepEqual(await observe({ outcome: undefined, image: undefined, decide: async () => incomplete }), done)
})

test('one fresh observation can resolve a contradiction but cannot trigger another retry', async () => {
  for (const resolved of [false, true]) {
    const images = []
    const decide = async ({ image }) => {
      images.push(image)
      return image === 'fresh' && resolved ? complete : incomplete
    }
    const retry = async (signal, feedback) => {
      assert.equal(feedback.result, 'incomplete')
      return observe({ signal, decide, image: 'fresh', outcome: {
        retried: true, step: Promise.resolve('applied'),
        retry() { assert.fail('Only one new frame is allowed') },
      } })
    }
    const result = observe({ decide, image: 'old', outcome: { retry, step: Promise.resolve('applied') } })
    if (resolved) assert.equal((await result)[0].name, 'done')
    else await assert.rejects(result, /无法确认/)
    assert.deepEqual(images, ['old', 'fresh'])
  }
})
