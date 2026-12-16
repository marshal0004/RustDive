import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { SpeechTurns } from '../desktop/duplex.mjs'
import { createDecider, decisionQuestion, decisionReviewer, planAfterStepCheck, routeSpeech, verdict } from '../desktop/dual-brain.mjs'
import { Session, defaults } from '../src/session.mjs'

const { signal } = new AbortController()
const click = { name: 'click', x: 250, y: 400, expectedEffect: 'The draft opens.' }
const effect = click.expectedEffect

for (const next of [click, { name: 'scroll', dy: 400 }]) {
  test('an independently grounded ' + next.name + ' can proceed while the previous effect is pending', async () => {
    let check
    const pending = Promise.withResolvers()
    const actions = await planAfterStepCheck({
      task: {}, effect, signal,
      verify: (verification) => {
        check = verification
        return pending.promise
      },
      plan: async () => [next],
    })
    assert.deepEqual(actions, [next])
    assert.equal(check.aborted, true)
    pending.resolve('not_applied')
  })
}

for (const actions of [
  [{ name: 'done', text: 'Saved.' }],
  [{ ...click, review: 'Needs confirmation' }],
  [{ name: 'key', key: 'primary+s' }],
  [{ name: 'type', text: 'Draft' }],
  [click, { name: 'type', text: 'Draft' }],
]) {
  test('a proposed ' + actions.map(({ name }) => name).join(' and ') + ' waits for step verification', async () => {
    let planned = false, released = false
    const check = Promise.withResolvers()
    const pending = planAfterStepCheck({
      task: {}, effect, signal,
      verify: () => check.promise,
      plan: async () => {
        planned = true
        return actions
      },
    })
    pending.then(() => { released = true })
    await flush()
    assert.equal(planned, true)
    assert.equal(released, false)
    check.resolve('applied')
    assert.deepEqual(await pending, actions)
  })
}

test('a previous effect known to have failed causes one replan with the observed feedback', async () => {
  const tasks = []
  const task = { goal: 'Edit the draft' }
  const corrected = { ...click, x: 630 }
  const result = await planAfterStepCheck({
    task, effect, signal,
    verify: async () => 'not_applied',
    plan: async (input) => {
      tasks.push(input)
      return [input.stepFeedback ? corrected : click]
    },
  })
  assert.deepEqual(tasks, [task, { ...task, stepFeedback: { result: 'not_applied', expectedEffect: effect } }])
  assert.deepEqual(result, [corrected])
})

test('an interrupted dependent plan ignores a late verification result', async () => {
  const controller = new AbortController()
  const check = Promise.withResolvers()
  let verification
  const pending = planAfterStepCheck({
    task: {}, effect, signal: controller.signal,
    verify: (current) => {
      verification = current
      return check.promise
    },
    plan: async (task) => {
      assert.equal(task.stepFeedback, undefined)
      return [{ name: 'type', text: 'Draft' }]
    },
  })
  await flush()
  controller.abort(Error('revision'))
  assert.equal(verification.aborted, true)
  check.resolve('not_applied')
  await assert.rejects(pending, /revision/)
})

function answer(name, choice, probability = 0.99) {
  return { name, type: 'choice', choice, probabilities: [{ value: choice, probability }] }
}

test('the fast brain abstains on timeout, invalid labels, and missing probability', async () => {
  const question = decisionQuestion('risk')
  const decide = createDecider({ valenUrl: 'http://localhost/v1/decisions' }, async () => {
    throw Error('unavailable')
  })
  assert.deepEqual(await decide({ input: { action: 'Enter' }, questions: [question], signal }), [])
  for (const result of [answer('risk', 'authorization'), answer('risk', 'low', 2), {
    ...answer('risk', 'low'), probabilities: [null],
  }])
    assert.equal(verdict([result], question), 'unknown')
})

test('two matching current candidate labels require a grounded choice', async () => {
  const task = { goal: 'Click Save' }
  const labels = [
    { text: 'Save', x: click.x, y: click.y },
    { text: 'Save', x: 800, y: 400 },
  ]
  const fallback = () => assert.fail('An ambiguous repeated label cannot become a click')
  const ambiguous = decisionReviewer(async () => [answer('target', 'ambiguous')], task, 'frame', {}, fallback, labels)
  await assert.rejects(ambiguous(click, signal), /不一致/)
  const agree = decisionReviewer(async () => [answer('target', 'ocr-0')], task, 'frame', {}, fallback, labels)
  await agree(click, signal)
  const mismatch = decisionReviewer(async () => [answer('target', 'ocr-1')], task, 'frame', {}, fallback, labels)
  await assert.rejects(mismatch(click, signal), /不一致/)
})

test('trusted canvas controls only need a choice and include progress context', async () => {
  const goal = { originalRequest: 'Use Sunset, then star it', revisions: ['Use Forest instead.'] }
  const task = { goal, history: [click] }
  const star = { name: 'click', x: 800, y: 900 }
  const controls = { star, selected: 'forest', favorite: false }
  const review = decisionReviewer(async ({ input, image, questions }) => {
    assert.deepEqual(questions.map(({ name }) => name), ['target'])
    assert.match(questions[0].instructions, /Later revisions replace conflicting instructions/)
    assert.equal(image, undefined)
    assert.deepEqual(input.request, goal)
    assert.equal(input.current.selected, 'forest')
    assert.equal(input.current.favorite, false)
    assert.equal(input.completed_actions[0].type, 'click')
    return [answer('target', 'star')]
  }, task, 'frame', controls, () => assert.fail('The anchored control already corroborates the proposal'))
  await review(star, signal)
})

test('late recognition from a superseded utterance cannot submit a stale command', async () => {
  const requests = [], submitted = []
  const turns = new SpeechTurns({
    preview: { cancel() {}, partial() {} },
    timing() {},
    takeover() { assert.fail('Microphone onset is not evidence of an addressed request') },
    transcript() {},
    classify: () => (_text, _final, signal) => new Promise((resolve) => requests.push({ resolve, signal })),
    submit: (...args) => submitted.push(args),
  })
  const first = turns.begin()
  const pending = turns.finish(first, 'Click Save')
  const second = turns.begin()
  assert.equal(requests[0].signal.aborted, true)
  requests[0].resolve('start')
  await pending
  const current = turns.finish(second, '改晚场')
  requests[1].resolve('revise')
  await current
  assert.deepEqual(submitted, [['改晚场', 'revise']])
})

test('an explicit mic gesture or revision prefix can resolve an uncertain addressee', () => {
  const uncertain = { addressed: 'unknown', complete: 'ready', route: 'start' }
  assert.equal(routeSpeech(uncertain, {}), 'unknown')
  assert.equal(routeSpeech(uncertain, { justOpened: true }), 'start')
  assert.equal(routeSpeech(uncertain, { explicitRevision: true }), 'revise')
  assert.equal(routeSpeech({ ...uncertain, addressed: 'background' }, { justOpened: true }), 'background')
  assert.equal(routeSpeech({ ...uncertain, complete: 'wait' }, { explicitRevision: true }), 'unknown')
})

test('a review-approved action that becomes stale is discarded before dispatch', async () => {
  const performed = [], approvals = []
  const session = new Session({
    focusToken: () => 'window-a',
    plan(task) {
      task.observe({ hash: task.rounds })
      task.setReviewer(() => {})
      if (task.rounds === 1) return [click]
      if (task.rounds === 2) return [{ ...click, x: 800 }]
      return [{ name: 'done', text: 'The draft is open.' }]
    },
    assessAction: (a) => ({ ...a, review: 'Valen · 风险待确认' }),
    revalidatePlan: (a) => a.x === 800,
    recordAction() {},
    perform: (a) => performed.push(a),
  }, (state) => {
    if (state.phase === 'review') {
      approvals.push(state)
      queueMicrotask(() => session.review(state.id, true))
    }
  })
  session.config = { ...defaults, mode: 'vision', brain: 'dual', fastDecision: true, desktop: true, quick: false }
  await session.submit('Open a draft')
  assert.equal(session.state.phase, 'done')
  assert.equal(approvals.length, 2)
  assert.notEqual(approvals[0].id, approvals[1].id)
  assert.deepEqual(performed.map(({ x, expectedEffect }) => [x, expectedEffect]), [[800, click.expectedEffect]])
})

test('an old approval cannot dispatch while a semantic voice revision is being classified', async () => {
  const queue = []
  const session = new Session({
    focusToken: () => 'window-a',
    plan(task) {
      queue.push(task.goal)
      task.setReviewer(() => {})
      return typeof task.goal === 'string' ? [click] : [{ name: 'done', text: 'The draft is ready for editing.' }]
    },
    assessAction: (a) => ({ ...a, review: 'Valen · 需确认' }),
    revalidatePlan: () => true,
    perform() { assert.fail('The old reviewed action must never run') },
  }, () => {})
  session.config = {
    ...defaults, mode: 'vision', brain: 'dual', fastDecision: true, reviseGoal: true,
    desktop: true, quick: false, countdown: false,
  }
  const classification = Promise.withResolvers()
  let replacement
  const turns = new SpeechTurns({
    preview: { cancel() {} },
    timing() {},
    transcript() {},
    classify: () => () => classification.promise,
    holdInput: () => session.holdVoiceInput(),
    submit: (text, route) => { replacement = session.submit(text, { voice: true, route }) },
  })
  const initial = session.submit('Save the draft')
  await flush()
  assert.equal(session.state.phase, 'review')
  const oldId = session.state.id
  const routed = turns.finish(turns.begin(), '只填内容，先别保存')
  session.review(oldId, true)
  await flush()
  assert.equal(queue.length, 1)
  classification.resolve('revise')
  await routed
  await Promise.all([initial, replacement])
  assert.deepEqual(queue[1], { originalRequest: 'Save the draft', revisions: ['只填内容，先别保存'] })
  assert.equal(session.state.phase, 'done')
})

test('background speech releases a pending action without replacing its task', async () => {
  const performed = []
  const session = new Session({
    plan(task) {
      return task.history.length ? [{ name: 'done', text: 'Finished' }] : [{ name: 'key', key: 'enter' }]
    },
    assessAction: (a) => ({ ...a, review: 'Valen · 需确认' }),
    revalidatePlan: () => true,
    recordAction() {},
    perform: (a) => performed.push(a.key),
  }, () => {})
  session.config = { ...defaults, mode: 'vision', brain: 'dual', fastDecision: true, desktop: true, quick: false, countdown: false }
  const classification = Promise.withResolvers()
  const turns = new SpeechTurns({
    preview: { cancel() {} },
    transcript() {},
    classify: () => () => classification.promise,
    holdInput: () => session.holdVoiceInput(),
    submit: () => assert.fail('Background speech must not submit a task'),
  })
  const task = session.submit('Apply the current selection')
  await flush()
  const routed = turns.finish(turns.begin(), '小王，改晚场')
  session.review(session.state.id, true)
  await flush()
  assert.deepEqual(performed, [])
  classification.resolve('background')
  await Promise.all([routed, task])
  assert.deepEqual(performed, ['enter'])
})
