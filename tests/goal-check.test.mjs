import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../desktop/config.mjs'
import { createGoalVerifier, planWithGoalCheck } from '../desktop/goal-check.mjs'
import { canvasGoal, canvasGoalMet, defaultPoster } from '../src/canvas-state.mjs'

test('Jev receives the goal and evidence with its own credential and can finish a task', async () => {
  const config = loadConfig('/missing', {
    SKYDIVE_GOAL_DECIDER: 'jev',
    TYPESAFE_API_KEY: 'jev-test-key',
    VALEN_API_KEY: 'valen-test-key',
    OPENAI_API_KEY: 'planner-test-key',
  })
  const verifier = createGoalVerifier(config)
  const goal = {
    originalRequest: 'Choose Sunset and set the title to Summit.',
    revisions: ['Choose Forest instead. Keep the requested title.'],
  }
  const task = { goal, canVerifyGoal: () => true }
  const visibleState = { theme: 'Forest', title: 'Summit' }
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
  assert.deepEqual(request.state, { text: JSON.stringify(goal), context: visibleState })
  assert.match(request.questions.goal_status.instructions, /Later revisions replace conflicting requirements/)
  assert.deepEqual(Object.keys(request.questions.goal_status.criteria), ['complete', 'incomplete', 'unknown'])
  assert.deepEqual(actions, [{ name: 'done', text: 'Jev 已核对界面，目标已完成' }])
  assert(pendingPlan.aborted)
})

test('a late complete result cannot finish an aborted task', async () => {
  const controller = new AbortController()
  const planner = Promise.withResolvers()
  const verifier = Promise.withResolvers()
  const pending = planWithGoalCheck({
    task: { goal: 'Choose Sunset', canVerifyGoal: () => true },
    visibleState: { theme: 'Sunset' },
    signal: controller.signal,
    plan: () => planner.promise,
    verifier: { name: 'Jev', decide: () => verifier.promise },
  })
  controller.abort()
  verifier.resolve({ choice: 'complete', probability: 0.99 })
  planner.resolve([{ name: 'done', text: 'Old planner completed' }])
  await assert.rejects(pending, { name: 'AbortError' })
})

test('selecting Jev without a key leaves completion checking unavailable', () => {
  const config = loadConfig('/missing', { SKYDIVE_GOAL_DECIDER: 'jev', VALEN_API_KEY: 'valen-test-key' })
  assert.equal(createGoalVerifier(config), null)
})

test('a favorite goal requires the target state and any requested preserved fields', () => {
  const initial = { ...defaultPoster, selected: 'forest', currentTitle: 'Solstice', favorite: true }
  const goal = canvasGoal('Remove this poster from favorites. Keep the current title and palette.', initial)
  assert.deepEqual(goal.expected, { favorite: false, selected: 'forest', currentTitle: 'Solstice' })
  assert(!canvasGoalMet(goal, initial))
  assert(!canvasGoalMet(goal, { ...initial, favorite: false, currentTitle: 'Another title' }))
  assert(!canvasGoalMet(goal, { ...initial, favorite: false, selected: 'sea' }))
  assert(canvasGoalMet(goal, { ...initial, favorite: false }))
  assert.deepEqual(canvasGoal('请收藏这张海报。', initial)?.expected, { favorite: true })
  for (const other of [
    'Reset the poster and then star it',
    'Remove this poster from favorites if its title is Solstice',
    'Rename the poster to “收藏这张海报”',
  ])
    assert.equal(canvasGoal(other, initial), null)
})

test('a reset goal requires a fresh reset and every default field including cleared annotations', () => {
  const goal = canvasGoal('Reset the poster to its default state using the Reset button.', {
    ...defaultPoster,
    resetVersion: 2,
  })
  assert(!canvasGoalMet(goal, { ...defaultPoster, resetVersion: 2 }))
  assert(!canvasGoalMet(goal, { ...defaultPoster, resetVersion: '3' }))
  assert(!canvasGoalMet(goal, { ...defaultPoster, hasAnnotations: true, resetVersion: 3 }))
  assert(canvasGoalMet(goal, { ...defaultPoster, resetVersion: 3 }))
})

test('a trusted canvas comparison skips remote verification and only finishes on fresh evidence', async () => {
  const planned = [{ name: 'wait', ms: 100 }]
  let plannerCalls = 0
  const options = {
    verifier: { decide: () => assert.fail('A locally checkable goal must not reach the provider') },
    visibleState: { favorite: false },
    plan: async () => {
      plannerCalls++
      return planned
    },
    signal: new AbortController().signal,
  }
  const task = { goal: 'Unstar the poster', canVerifyGoal: () => true }
  const done = await planWithGoalCheck({ ...options, task, localCompletion: true })
  assert.equal(done[0].name, 'done')
  assert.equal(plannerCalls, 0)
  const alreadySatisfied = await planWithGoalCheck({
    ...options,
    task: { ...task, history: [], canVerifyGoal: () => false },
    localCompletion: true,
  })
  assert.deepEqual(alreadySatisfied, done)
  assert.equal(plannerCalls, 0)
  assert.deepEqual(await planWithGoalCheck({ ...options, task, localCompletion: false }), planned)
  assert.deepEqual(
    await planWithGoalCheck({
      ...options,
      task: { ...task, history: [{ name: 'click' }], canVerifyGoal: () => false },
      localCompletion: true,
    }),
    planned,
  )
})

test('usable verification can recover a failed planner request, while an unknown verdict preserves the error', async () => {
  const failure = Error('planner unavailable')
  const options = {
    task: { goal: 'Change the poster title', canVerifyGoal: () => true },
    visibleState: { title: 'Summit' },
    signal: new AbortController().signal,
    plan: async () => {
      throw failure
    },
  }
  const verify = (choice) => ({
    name: 'Jev',
    decide: async () => {
      await new Promise((resolve) => setImmediate(resolve))
      return { choice, probability: 0.98 }
    },
  })
  const done = await planWithGoalCheck({ ...options, verifier: verify('complete') })
  assert.equal(done[0].name, 'done')
  await assert.rejects(planWithGoalCheck({ ...options, verifier: verify('unknown') }), failure)
})
