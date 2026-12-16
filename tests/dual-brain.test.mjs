import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { SpeechTurns } from '../desktop/duplex.mjs'
import { confirmListSelection, createDecider, decisionQuestion, decisionReviewer, routeSpeech, verdict } from '../desktop/dual-brain.mjs'
import { Session, defaults } from '../src/session.mjs'

const { signal } = new AbortController()
const click = { name: 'click', x: 250, y: 400, expectedEffect: 'The draft opens.' }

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

test('a new utterance during pointer travel blocks mouse-down on the old approval', async () => {
  let moved = false, pressed = false
  const session = new Session({
    focusToken: () => 'window-a',
    plan(task) {
      task.setReviewer(() => {})
      return [click]
    },
    assessAction: (a) => ({ ...a, review: 'Confirm' }),
    revalidatePlan: () => true,
    perform(_action, _config, _signal, assertFocus) {
      moved = true
      const release = session.holdVoiceInput()
      try {
        assertFocus()
        pressed = true
      } finally {
        release()
      }
    },
  }, (state) => {
    if (state.phase === 'review') queueMicrotask(() => session.review(state.id, true))
  })
  session.config = { ...defaults, mode: 'vision', brain: 'dual', fastDecision: true, desktop: true, quick: false }
  await session.submit('Open a draft')
  assert.equal(moved, true)
  assert.equal(pressed, false)
  assert.equal(session.state.phase, 'error')
})

test('a subtle filter update requires a fresh, high-confidence selection verdict', async () => {
  const options = { action: click, label: 'Assigned', frame: 'latest', signal }
  for (const [choice, probability, expected] of [
    ['bottom', 0.98, true],
    ['bottom', 0.78, false],
    ['bottom', 0.8395, false],
    ['top', 0.99, false],
    ['unknown', 0.99, false],
  ]) {
    const decide = async ({ questions, input, image }) => {
      assert.equal(questions.length, 1)
      assert.equal(questions[0].name, 'selection')
      assert.deepEqual(input, { target_label: 'Assigned' })
      assert.equal(image, 'latest')
      return [answer('selection', choice, probability)]
    }
    assert.equal(await confirmListSelection(decide, options), expected)
  }
  const shouldSkip = () => assert.fail('missing label, frame or click')
  for (const problem of [{ label: '' }, { frame: null }, { action: { name: 'type' } }])
    assert(!await confirmListSelection(shouldSkip, { ...options, ...problem }))
  const cancelled = new AbortController()
  await assert.rejects(confirmListSelection(async () => {
    cancelled.abort()
    return [answer('selection', 'bottom')]
  }, { ...options, signal: cancelled.signal }), { name: 'AbortError' })
})

test('typed tag review vetoes repeated OCR labels and non-unique adjacent coordinates', async () => {
  const decide = async () => [{
    name: 'target_bbox', type: 'bbox', confidence: 0.75,
    bbox: [0.21, 0.38, 0.29, 0.42], point: [0.25, 0.4],
  }]
  const review = (labels, landmarks) => decisionReviewer(decide, {
    goal: 'Click Details', streamTag: true, label: 'Details', landmarks,
    tagLabels: Promise.resolve(labels),
  }, 'frame', null, () => assert.fail('no fallback on ambiguity'))
  const repeated = [{ text: 'Details' }, { text: ' details ' }]
  await assert.rejects(review(repeated, [click])(click, signal), /多个/)
  await assert.rejects(review([], [click, { x: 265, y: 400 }])(click, signal), /不一致/)
  await review([{ text: 'Details' }], [click])(click, signal)
})
