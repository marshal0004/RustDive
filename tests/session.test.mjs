import test from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../src/session.mjs'
import { action, parseResult, toPoint, needsReview, delay } from '../src/actions.mjs'
import { planLocal } from '../src/local.mjs'

const click = { name: 'click', x: 30, y: 40 }
const done = { name: 'done', text: 'OK' }
function harness(extra = {}, config = {}) {
  const actions = [],
    states = []
  const session = new Session({ perform: (a) => actions.push(a), ...extra }, (s) => states.push(s))
  session.config = { ...session.config, ...config }
  return { session, actions, states }
}

test('coordinates, control characters and tool names form a closed protocol', () => {
  assert.deepEqual(action({ ...click, eval: 'bad' }), click)
  for (const bad of [
    { ...click, x: -1 },
    { ...click, y: Infinity },
    { ...click, x: '123' },
    { name: 'key', key: 'primary+q' },
    { name: 'type', text: 'hello\n' },
    { name: 'exec' },
    { name: 'wait', ms: 99999 },
    {
      name: 'draw',
      points: [
        [0, 0],
        [9, 1001],
      ],
    },
  ]) {
    assert.throws(() => action(bad))
  }
  assert.throws(() => parseResult(JSON.stringify({ actions: [done, click] })))
  assert.throws(() => parseResult(JSON.stringify({ actions: Array(9).fill(click) })))
  assert.deepEqual(parseResult('```json\n{"actions":[{"name":"done","text":"OK"}]}\n```'), [done])
  assert.deepEqual(toPoint({ x: 1000, y: 1000 }, { x: -1500, y: 40, width: 1500, height: 920 }), {
    x: -1,
    y: 959,
  })
})
test('local commands work in English and Chinese', () => {
  assert.deepEqual(planLocal('点击 30,40')[0], click)
  assert.deepEqual(planLocal('click 30,40 then 输入 Sky')[1], { name: 'type', text: 'Sky' })
  assert.throws(() => planLocal('press', {}))
})
test('old inference cannot act after steering even if it ignores abort', async () => {
  const slow = Promise.withResolvers()
  const { session, actions } = harness(
    { plan: ({ goal }) => (goal === 'slow' ? slow.promise : [done]) },
    { mode: 'vision' },
  )
  const old = session.submit('slow')
  await session.submit('fast')
  slow.resolve([click, done])
  await old
  assert.equal(session.state.text, 'OK')
  assert.deepEqual(actions, [])
  assert.equal(session.memory[0].goal, 'slow')
})
test('approval belongs to one action and one request', async () => {
  const { session, actions } = harness({}, { desktop: true })
  const old = session.submit('click 30,40')
  const stale = session.state.id
  assert.equal(session.state.phase, 'review')
  const current = session.submit('type safe')
  session.review(stale, true)
  await old
  assert.equal(session.state.phase, 'review')
  assert.deepEqual(actions, [])
  session.review(session.state.id, true)
  await current
  assert.deepEqual(actions, [{ name: 'type', text: 'safe' }])
  assert.equal(needsReview({ ...click, review: '确认' }, { desktop: true, fastClicks: true }), true)
  assert.equal(needsReview({ name: 'key', key: 'enter' }, { desktop: true, fastClicks: true }), true)
})
test('takeover aborts execution and forces replanning from a fresh frame', async () => {
  let rounds = 0
  const { session, actions } = harness(
    {
      plan: () => (++rounds === 1 ? [{ name: 'wait', ms: 2000 }, click] : [done]),
    },
    { mode: 'vision' },
  )
  const pending = session.submit('new goal')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(session.state.phase, 'running')
  session.takeOver()
  await pending
  assert.equal(session.state.phase, 'paused')
  await session.resume()
  assert.deepEqual(actions, [])
  assert.equal(rounds, 2)
  assert.equal(session.state.phase, 'done')
})
test('reject complete plan when any action violates guide mode', async () => {
  const { session, actions } = harness(
    { plan: () => [{ name: 'mark', x: 20, y: 20 }, click, done] },
    { mode: 'vision', guide: true },
  )
  await session.submit('mark')
  assert.equal(session.state.phase, 'error')
  assert.deepEqual(actions, [])
})
test('escape twice in a second exits, one press stops and invalidates a review', async () => {
  let exits = 0
  const { session, actions } = harness({ exit: () => exits++ }, { desktop: true })
  const pending = session.submit('click 30,40')
  const id = session.state.id
  session.escape(0)
  session.review(id, true)
  await pending
  session.escape(1001)
  assert.equal(exits, 0)
  session.escape(1600)
  assert.equal(exits, 1)
  assert.deepEqual(actions, [])
})
test('memory is limited, resettable and does not contain screens', async () => {
  const { session } = harness()
  for (let i = 0; i < 7; i++) await session.submit('click 30,' + i)
  assert.equal(session.memory.length, 4)
  session.forget()
  assert.deepEqual(session.memory, [])
})
test('interruption rejects a pending wait without dispatching the next click', async () => {
  const { session, actions } = harness()
  const p = session.submit('wait 1000; click 30,40')
  session.stop()
  await p
  assert.deepEqual(actions, [])
  const c = new AbortController()
  c.abort()
  assert.throws(() => delay(10, c.signal))
})

test('multi-action model loops stop before a third identical batch', async () => {
  const { session, actions } = harness(
    { plan: () => [click, { name: 'type', text: 'sample' }] },
    { mode: 'vision' },
  )
  await session.submit('fill a field')
  assert.equal(session.state.phase, 'error')
  assert.match(session.state.text, /重复/)
  assert.equal(actions.length, 4)
})

test('offline fallback rejects withdrawn, conditional and malformed commands before dispatch or review', async () => {
  for (const quick of [true, false])
    for (const fastClicks of [true, false]) {
      const { session, actions, states } = harness({}, { desktop: true, localOcr: true, quick, fastClicks })
      for (const text of [
        '向下滚动，等等，先别动',
        '向下滚动，如果菜单已经打开',
        'scroll down if the menu is open',
        '点击 500,500，算了，先别点',
        'click 500,500 if the menu is open',
        'click 500,500 or 300,300',
        '向下滚动；点击 500,500，只在菜单打开时',
        '拖动 10,10 到 50,50，还是不要了',
        'scroll down; click 200,400 now',
        'click 500,500 then cancel',
        'click -4,10',
      ]) {
        await session.submit(text)
        assert.ok(['idle', 'error'].includes(session.state.phase), text)
        assert.deepEqual(actions, [], text)
        assert.equal(
          states.some((s) => s.phase === 'review'),
          false,
          text,
        )
      }
    }
})

test('withdrawal cancels older reviews and never treats quoted literals as commands', async () => {
  const { session, actions } = harness({}, { desktop: true })
  const pending = session.submit('click 100,100')
  const stale = session.state.id
  await session.submit('点击 500,500，算了，先别点')
  session.review(stale, true)
  await pending
  assert.equal(session.state.phase, 'idle')
  assert.deepEqual(actions, [])
  for (const [prompt, literal] of [
    ['输入“不要点击”', '不要点击'],
    ['type "wait; then cancel if needed"', 'wait; then cancel if needed'],
  ]) {
    const task = session.submit(prompt)
    assert.equal(session.state.phase, 'review')
    session.review(session.state.id, true)
    await task
    assert.deepEqual(actions.pop(), { name: 'type', text: literal })
  }
})

test('offline grammar keeps practice suggestions and complete multi-step commands', () => {
  const anchors = { forest: { x: 10, y: 20 }, title: { x: 40, y: 50 } }
  assert.deepEqual(planLocal('把配色换成松林', anchors)[0], { name: 'click', ...anchors.forest })
  assert.equal(planLocal('换成松林，然后把标题改成 远山', anchors)[3].text, '远山')
  assert.deepEqual(planLocal('move 10,20; wait 200; drag 10,20 to 30,40').slice(0, -1), [
    { name: 'move', x: 10, y: 20 },
    { name: 'wait', ms: 200 },
    { name: 'drag', x: 10, y: 20, x2: 30, y2: 40 },
  ])
})

test('an explicit model wait is not followed by another fixed observation delay', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let rounds = 0
  const { session } = harness(
    { plan: () => (++rounds === 1 ? [{ name: 'wait', ms: 100 }] : [done]) },
    { mode: 'vision' },
  )
  const pending = session.submit('observe again')
  await new Promise((resolve) => setImmediate(resolve))
  t.mock.timers.tick(99)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(rounds, 1)
  t.mock.timers.tick(1)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(rounds, 2)
  await pending
  assert.equal(session.state.phase, 'done')
})
