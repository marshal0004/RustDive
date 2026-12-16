import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../desktop/config.mjs'
import { createGoalVerifier, planWithGoalCheck } from '../desktop/goal-check.mjs'

test('Jev receives the goal and evidence with its own credential and can finish a task', async () => {
  const config = loadConfig('/missing', {
    SKYDIVE_GOAL_DECIDER: 'jev',
    TYPESAFE_API_KEY: 'jev-test-key',
    VALEN_API_KEY: 'valen-test-key',
    OPENAI_API_KEY: 'planner-test-key',
  })
  const verifier = createGoalVerifier(config)
  const task = { goal: 'Choose Sunset and set the title to Summit', canVerifyGoal: () => true }
  const visibleState = { theme: 'Sunset', title: 'Summit' }
  let checkRequest
  let pendingPlan
  const actions = await planWithGoalCheck({
    verifier,
    task,
    visibleState,
    signal: new AbortController().signal,
    plan: (signal) => {
      pendingPlan = signal
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    },
    send: async (url, init) => {
      checkRequest = { url, init }
      return Response.json({
        answers: { goal_status: { type: 'choice', choice: 'complete', probabilities: { complete: 0.98 } } },
      })
    },
  })
  assert.equal(verifier.endpoint, 'https://api.typesafe.ai')
  assert.equal(checkRequest.url, 'https://api.typesafe.ai/v1/systemone')
  assert.equal(checkRequest.init.headers.Authorization, 'Bearer jev-test-key')
  assert.equal(checkRequest.init.redirect, 'error')
  const request = JSON.parse(checkRequest.init.body)
  assert.equal(request.model, 'jev-latest')
  assert.deepEqual(request.state, { text: task.goal, context: visibleState })
  assert.deepEqual(Object.keys(request.questions.goal_status.criteria), ['complete', 'incomplete', 'unknown'])
  assert.deepEqual(actions, [{ name: 'done', text: 'Jev 已核对界面，目标已完成' }])
  assert(pendingPlan.aborted)
})

test('selecting Jev without a key leaves completion checking unavailable', () => {
  const config = loadConfig('/missing', { SKYDIVE_GOAL_DECIDER: 'jev', VALEN_API_KEY: 'valen-test-key' })
  assert.equal(createGoalVerifier(config), null)
})

test('Jev cancels error response streams and falls back to planner on invalid JSON', async () => {
  const config = loadConfig('/missing', {
    SKYDIVE_GOAL_DECIDER: 'jev',
    TYPESAFE_API_KEY: 'jev-test-key',
  })
  const verifier = createGoalVerifier(config)
  const task = { goal: 'Click Save', canVerifyGoal: () => true }

  let cancelled = false
  await assert.rejects(
    verifier.decide({ goal: task.goal, visibleState: {} }, new AbortController().signal, async () => ({
      ok: false,
      status: 503,
      body: {
        cancel() {
          cancelled = true
        },
      },
    })),
    /HTTP 503/,
  )
  assert.equal(cancelled, true)

  const fallback = [{ name: 'click', x: 100, y: 100 }]
  const actions = await planWithGoalCheck({
    verifier,
    task,
    visibleState: { screen: 'home' },
    signal: new AbortController().signal,
    plan: async () => fallback,
    send: async () => new Response('invalid-json', { status: 200 }),
  })
  assert.deepEqual(actions, fallback)
})
