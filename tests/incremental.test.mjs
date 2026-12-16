import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { IncrementalPlan, VoiceOnset, singleBrainRoute } from '../desktop/incremental.mjs'
import { SpeechTurns } from '../desktop/duplex.mjs'
import { Session, defaults } from '../src/session.mjs'
import { ocrTarget } from '../src/actions.mjs'

const box = { x: 230, y: 520, width: 110, height: 60, text: 'Save' }
const scene = { id: 'original', labels: [box] }
const click = { name: 'click', x: box.x, y: box.y }
const settings = {
  ...defaults,
  incremental: true,
  mode: 'vision',
  modelSlot: 'primary',
  desktop: true,
  fastClicks: true,
  localOcr: true,
}
const gemini = { ...settings, mode: 'live', liveProvider: 'gemini' }
const { signal } = new AbortController()

function setup(t, overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const calls = [],
    marks = [],
    stages = [],
    hints = []
  const draft = new IncrementalPlan({
    settings,
    route: 'text',
    focus: () => 'window',
    read: async () => scene,
    preview: (a) => marks.push(a),
    stage: (s) => stages.push(s),
    hint: (s) => hints.push(s),
    timing: () => {},
    plan(goal, observation, signal, activity) {
      calls.push({ goal, signal })
      activity.request()({ prompt_tokens: 3, completion_tokens: 2 })
      return [{ ...click }]
    },
    ...overrides,
  })
  const tick = async (ms = 100) => {
    t.mock.timers.tick(ms)
    await flush()
  }
  t.after(() => draft.cancel())
  return { draft, calls, marks, stages, hints, tick }
}

test('a verified warm label can give feedback before the endpoint but never authorizes a click', async (t) => {
  const { draft, calls, marks, stages, tick } = setup(t, {
    settings: { ...settings, modelSlot: 'deepseek', localOcr: false, continuous: true, prelocate: true },
    route: 'vision',
    read: async (_signal, intent) => ({ id: 'scene', indexed: intent.label === 'Sunset' }),
  })
  draft.partial('Click Sunset')
  await tick()
  assert.equal(stages.at(-1), 'located')
  draft.seal('Click Sunset')
  assert.equal(await draft.match('Click Sunset', { id: 'scene' }, signal), null)
  assert.deepEqual(calls, [])
  assert.deepEqual(marks, [])
})

test('single-model speech requires explicit consent and an eligible route', () => {
  assert.equal(singleBrainRoute(settings, { textOnly: true }), 'text')
  assert.equal(singleBrainRoute({ ...settings, modelSlot: 'alternate' }, { textOnly: true }), 'text')
  assert.equal(singleBrainRoute({ ...settings, modelSlot: 'deepseek' }), 'vision')
  assert.equal(singleBrainRoute(gemini), 'gemini')
  for (const route of [
    defaults,
    { ...settings, incremental: false },
    { ...settings, verifyGoal: true },
    { ...settings, mode: 'local' },
    { ...gemini, liveProvider: 'openai' },
    { ...settings, modelSlot: 'valen' },
  ])
    assert.equal(singleBrainRoute(route, { textOnly: true }), null)
  assert.equal(singleBrainRoute(settings, { textOnly: false }), null)
})

test('local onset needs 50 ms of continuous energy and 200 ms of quiet before rearming', () => {
  const onset = new VoiceOnset()
  const voiced = (n = 160) => onset.push(new Float32Array(n).fill(0.08))
  const silence = (n) => onset.push(new Float32Array(n))
  assert.equal(silence(0), false)
  assert.equal(voiced(799), false)
  silence(160)
  assert.equal(voiced(640), false)
  assert.equal(voiced(), true)
  assert.equal(voiced(1600), false)
  silence(3199)
  assert.equal(voiced(800), false)
  silence(3200)
  assert.equal(voiced(800), true)
})

test('a partial overlaps inference but only a matching final command can open desktop approval', async (t) => {
  const { draft, calls, marks, tick } = setup(t)
  const performed = []
  let pending
  const host = {
    focusToken: () => 'window',
    async plan(task, signal) {
      assert.equal(task.activity, draft.activity)
      await task.observeAfterInput(
        () => task.rounds,
        (value) => value,
      )
      if (task.rounds === 1) return draft.match(task.goal, scene, signal)
      return [{ name: 'done', text: 'Saved' }]
    },
    perform(a) {
      performed.push(a.name)
    },
  }
  const session = new Session(host, () => {})
  session.config = settings
  const turns = new SpeechTurns({
    takeover() {},
    transcript() {},
    timing() {},
    preview: { cancel() {} },
    prepare: () => draft,
    submit(text) {
      pending = session.submit(text, { voice: true, voiceActivity: draft.activity })
    },
    stop: () => session.stop(),
  })
  const turn = turns.begin()
  turns.partial('Click', turn)
  turns.partial('Click Save', turn)
  await tick(99)
  assert.equal(calls.length, 0)
  turns.partial('Click Save.', turn)
  await tick(1)
  assert.equal(calls.length, 1)
  assert.equal(marks[0].name, 'mark')
  assert.equal(marks[0].preview, true)
  assert.equal(session.state.phase, 'idle')
  assert.equal(await draft.match('Click Save', scene, signal), null)
  turns.finish(turn, 'Click Save!')
  turns.finish(turn, 'Click Save!')
  await flush()
  assert.equal(marks.at(-1).name, 'clearPreview')
  assert.equal(session.state.phase, 'review')
  assert.equal(session.state.countdownMs, 0)
  assert.deepEqual(performed, [])
  session.review(session.state.id, true)
  await pending
  assert.deepEqual(performed, ['click'])
  assert.equal(session.state.report.requests.length, 1)
  assert.equal(session.state.report.tokens.total, 5)
})

test('continuation revokes a live request, even when a new safe phrase follows', async (t) => {
  const { draft, calls, marks, tick } = setup(t)
  draft.partial('Click Save')
  await tick()
  draft.partial('Click Save only if')
  assert.equal(calls[0].signal.aborted, true)
  assert.equal(marks.at(-1).name, 'clearPreview')
  draft.partial('Circle Save')
  await tick()
  assert.equal(calls.length, 1)
  draft.seal('Circle Save')
  assert.equal(await draft.match('Circle Save', scene, signal), null)
})

test('a changed screen, changed final or stale foreground cannot reuse a draft', async (t) => {
  let focus = 'A'
  const { draft, calls, tick } = setup(t, { focus: () => focus })
  draft.partial('Click Save')
  await tick()
  focus = 'B'
  await tick(120)
  assert.equal(calls[0].signal.aborted, true)
  focus = 'A'
  draft.seal('Click Save')
  assert.equal(await draft.match('Click Save', scene, signal), null)
})

for (const [name, phrase, observation] of [
  ['revised', 'Click Save note', scene],
  ['changed scene', 'Click Save', { ...scene, id: 'changed' }],
]) {
  test(name + ' aborts speculation and lets the final planner decide', async (t) => {
    const { draft, calls, tick } = setup(t)
    draft.partial('Click Save')
    await tick()
    draft.seal(phrase)
    assert.equal(await draft.match(phrase, observation, signal), null)
    assert.equal(calls[0].signal.aborted, true)
  })
}

test('open-vocabulary partials can prelocate local text but cannot send it to the provider', async (t) => {
  const observation = { id: 'private', labels: [{ ...box, text: 'New folder' }] }
  const { draft, calls, marks, tick } = setup(t, { read: () => observation })
  draft.partial('Click New folder')
  await tick()
  assert.equal(marks[0].name, 'mark')
  assert.equal(calls.length, 0)
  await tick(2100)
  assert.equal(marks.at(-1).name, 'clearPreview')
  draft.seal('Click New folder')
  assert.equal(await draft.match('Click New folder', observation, signal), null)
})

test('a task abort releases a blocked speculative response even when transport ignores abort', async (t) => {
  const { draft, tick } = setup(t, { plan: () => new Promise(() => {}) })
  draft.partial('Click Save')
  await tick()
  draft.seal('Click Save')
  const ctl = new AbortController()
  const result = draft.match('Click Save', scene, ctl.signal)
  ctl.abort()
  await assert.rejects(result, { name: 'AbortError' })
})

for (const [name, actions] of [
  ['wrong position', [{ ...click, x: 200 }]],
  ['wrong gesture', [{ ...click, name: 'mark' }]],
  ['extra interaction', [click, { name: 'type', text: 'No' }]],
  ['duplicate click', [click, click]],
]) {
  test('reject a model draft with ' + name, async (t) => {
    const { draft, tick } = setup(t, { plan: () => actions })
    draft.partial('Click Save')
    await tick()
    draft.seal('Click Save')
    assert.equal(await draft.match('Click Save', scene, signal), null)
  })
}

test('no speculative dispatch after reset, lost focus, unsupported speech or failed OCR', async (t) => {
  const read = Promise.withResolvers()
  let focus = false
  const { draft, calls, marks, tick } = setup(t, {
    focus: () => {
      if (!focus) throw Error('desktop gone')
      return 'A'
    },
    read: () => read.promise,
  })
  draft.partial('Click Save')
  focus = true
  draft.partial('Click Save then send it')
  await tick()
  draft.partial('Click Save')
  await tick()
  draft.cancel()
  read.resolve(scene)
  await flush()
  assert.deepEqual(calls, [])
  assert.deepEqual(marks, [])
})

test('Gemini needs a final, unambiguous provider command and keeps OCR binding', async (t) => {
  const { draft, calls, hints, tick } = setup(t, { route: 'gemini', settings: gemini })
  draft.partial('Click Save', true)
  await tick()
  assert.deepEqual(hints, ['Click Save'])
  assert.equal(await draft.match('Click Save', scene, signal), null)
  draft.seal('placeholder')
  assert.equal(await draft.match('Click Save note', scene, signal), null)
  assert.equal(await draft.match('Click Save', { ...scene, labels: [box, box] }, signal), null)
  const [a] = await draft.match('Click Save', scene, signal)
  assert.equal(a[ocrTarget], 'Save')
  assert.ok(a.review)
  assert.deepEqual(calls, [])
  draft.cancel()
  assert.equal(await draft.match('Click Save', scene, signal), null)
})

test('guidance and custom instructions take priority over Gemini local clicks', async (t) => {
  const { draft, marks, tick } = setup(t, { route: 'gemini', settings: { ...gemini, guide: true } })
  draft.partial('Click Save')
  await tick()
  assert.deepEqual(marks, [])
  draft.seal('')
  assert.equal(draft.canMatch('Click Save'), false)
  assert.equal(draft.canMatch('Circle Save'), true)
  draft.settings.instructions = 'Always use the menu'
  assert.equal(draft.canMatch('Circle Save'), false)
})

test('takeover during Gemini transcription cannot resume the placeholder goal', async () => {
  let calls = 0
  const session = new Session(
    {
      plan(task, signal) {
        calls++
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
      },
    },
    () => {},
  )
  session.config = gemini
  const pending = session.submit('placeholder', { voice: true })
  session.takeOver()
  await pending
  await session.resume()
  assert.equal(session.state.phase, 'idle')
  assert.equal(calls, 1)
})

test('a final withdrawal cancels a local ASR task before planning', async () => {
  let calls = 0
  const session = new Session(
    {
      plan() {
        calls++
      },
    },
    () => {},
  )
  session.config = settings
  await session.submit('点击保存，算了', { voice: true })
  assert.equal(calls, 0)
  assert.equal(session.state.phase, 'idle')
})

test('only a fresh matching state transition can verify a canvas click', async (t) => {
  const { draft } = setup(t, { route: 'gemini', settings: { ...gemini, desktop: false } })
  const controls = { dusk: box, selected: 'sea' }
  draft.seal('placeholder')
  const plan = await draft.match('Click Sunset', { controls, id: 'canvas' }, signal)
  assert.equal(plan[0].name, 'click')
  assert.equal(draft.confirm('Click Sunset', controls), null)
  assert.equal(draft.confirm('Click Sunset', { ...controls, selected: 'forest' }), null)
  assert.equal(draft.confirm('Click Sunset then click Favorite', { ...controls, selected: 'dusk' }), null)
  assert.equal(draft.confirm('Click Sunset', { ...controls, selected: 'dusk' })[0].name, 'done')
  assert.equal(draft.confirm('Click Sunset', { ...controls, selected: 'dusk' }), null)
})

test('a conditional or sequential continuation aborts early planning and never commits a prefix', async (t) => {
  const { draft, marks, calls, tick } = setup(t)
  draft.partial('Click Save')
  await tick()
  draft.partial('Click Save, then')
  assert.equal(calls[0].signal.aborted, true)
  await tick()
  assert.equal(marks.at(-1).name, 'mark')
  draft.partial('Click Save, then circle Help')
  await tick()
  assert.equal(calls.length, 1)
  draft.partial('Click Save, then wait')
  assert.equal(marks.at(-1).name, 'clearPreview')
  draft.seal('Click Save, then wait')
  assert.equal(await draft.match('Click Save, then wait', scene, signal), null)
})

test('a local pause after an incomplete verb or connector keeps one turn and submits the entire request', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const submitted = []
  let count = 0,
    stopped = 0,
    incomplete = 0
  const turns = new SpeechTurns({
    takeover() {},
    transcript() {},
    timing() {},
    preview: { cancel() {} },
    prepare() {
      count++
      return { partial() {}, cancel() {}, seal() {} }
    },
    submit: (text) => submitted.push(text),
    stop: () => stopped++,
    incomplete: () => incomplete++,
  })
  function segment(text) {
    turns.local(text, false)
    turns.local(text, true)
  }
  segment('Click')
  t.mock.timers.tick(900)
  assert.deepEqual(submitted, [])
  segment('Save then')
  t.mock.timers.tick(500)
  segment('circle Help')
  assert.equal(count, 1)
  assert.deepEqual(submitted, ['Click Save then circle Help'])
  segment('请点击')
  segment('设置')
  assert.equal(submitted[1], '请点击设置')
  for (const stop of ['停止', '停下', '撤回', 'pause', 'cancel']) {
    segment('点击')
    segment(stop)
  }
  assert.equal(stopped, 5)
  assert.equal(submitted.length, 2)
  segment('点击设置然后')
  t.mock.timers.tick(1200)
  assert.equal(incomplete, 1)
  assert.equal(submitted.length, 2)
  segment('Click')
  turns.reset()
  t.mock.timers.tick(1200)
  assert.equal(incomplete, 1)
})

test('native DeepSeek can prepare from pixels alone but cannot bypass desktop review', async (t) => {
  const frame = { id: 'masked-image', frame: 'synthetic jpeg' }
  const { draft, calls, marks, tick } = setup(t, {
    route: 'vision',
    settings: { ...settings, modelSlot: 'deepseek', localOcr: false },
    read: () => frame,
    plan(goal, observation) {
      calls.push(goal)
      assert.equal(observation, frame)
      assert.equal(observation.labels, undefined)
      return [click]
    },
  })
  draft.partial('Click Settings')
  await tick()
  assert.deepEqual(calls, ['Click Settings'])
  assert.deepEqual(marks, [])
  assert.equal(await draft.match('Click Settings', frame, signal), null)
  draft.seal('Click Settings')
  const [proposal] = await draft.match('Click Settings', frame, signal)
  assert.equal(proposal.name, 'click')
  assert.match(proposal.review, /Settings/)
  assert.equal(proposal[ocrTarget], undefined)
})

for (const [offset, accepted] of [
  [4, true],
  [15, false],
  [60, false],
]) {
  test(`fast visual canvas proposal with vertical offset ${offset} stays inside its target`, async (t) => {
    const controls = { dusk: box, selected: 'sea' }
    const frame = { id: 'masked-image', controls }
    const { draft, calls, tick } = setup(t, {
      route: 'vision',
      settings: {
        ...settings,
        modelSlot: 'deepseek',
        speed: 'fast',
        desktop: false,
        localOcr: false,
      },
      read: () => frame,
      plan(goal) {
        calls.push(goal)
        return [{ ...click, y: box.y + offset }]
      },
    })
    draft.partial('Click Sunset')
    await tick(24)
    assert.equal(calls.length, 0)
    await tick(1)
    assert.deepEqual(calls, ['Click Sunset'])
    draft.seal('Click Sunset')
    assert.deepEqual(await draft.match('Click Sunset', frame, signal), accepted ? [click] : null)
    assert.equal(draft.confirm('Click Sunset', controls), null)
    const changed = { ...controls, selected: 'dusk' }
    assert.equal(!!draft.confirm('Click Sunset', changed), accepted)
  })
}

test('an early native screenshot cannot authorize an action on a different frame', async (t) => {
  const { draft, calls, tick } = setup(t, {
    route: 'vision',
    settings: { ...settings, modelSlot: 'deepseek', localOcr: false },
    read: () => ({ id: 'original', frame: 'synthetic jpeg' }),
  })
  draft.partial('点击设置')
  await tick()
  draft.seal('点击设置')
  assert.equal(await draft.match('点击设置', { id: 'changed' }, signal), null)
  assert.equal(calls[0].signal.aborted, true)
})
