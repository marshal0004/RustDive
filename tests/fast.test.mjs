import test from 'node:test'
import assert from 'node:assert/strict'
import { quickPlan } from '../src/fast.mjs'
import { Session } from '../src/session.mjs'
import { resolveLabel } from '../desktop/ocr.mjs'

const desktop = { mode: 'vision', desktop: true }
const done = { name: 'done', text: '已完成' }
function harness(config = {}, extra = {}) {
  const actions = []
  const plans = []
  const session = new Session(
    {
      plan(task) {
        plans.push(task)
        return [done]
      },
      perform: (a) => actions.push(a),
      ...extra,
    },
    () => {},
  )
  Object.assign(session.config, desktop, config)
  return { session, plans, actions }
}

test('exact one-step commands use local actions in English and Chinese', () => {
  for (const [text, expected] of [
    [' Open a new tab! ', { name: 'key', key: 'primary+t' }],
    ['重做。', { name: 'key', key: 'primary+shift+z' }],
    ['scroll to the bottom', { name: 'key', key: 'end' }],
    ['清空标注', { name: 'clear' }],
    ['Scroll UP 1200 pixels', { name: 'scroll', dy: -1200 }],
    ['向下滚动', { name: 'scroll', dy: 380 }],
    ['向上滚动 250 像素！', { name: 'scroll', dy: -250 }],
    ['点击 0，1000', { name: 'click', x: 0, y: 1000 }],
    ['move 990, 45', { name: 'move', x: 990, y: 45 }],
  ])
    assert.deepEqual(quickPlan(text, desktop), [expected, done], text)
})

test('free text, chained commands and other modes keep the selected planner', () => {
  for (const prompt of [
    'do not scroll down',
    'scroll down if the menu is open',
    '不要点击 1,2',
    'click 12,13 then undo',
    '新建标签页；全选',
    'click Save',
    'type "x"',
    'click "x" then click "y"',
  ])
    assert.equal(quickPlan(prompt, { ...desktop, localOcr: true }), null, prompt)
  for (const options of [{ desktop: false }, { mode: 'live' }, { quick: false }])
    assert.equal(quickPlan('next tab', { ...desktop, ...options }), null)
  assert.equal(quickPlan('click "Save"', desktop), null)
})

test('invalid explicit values stop locally without capture, action or model fallback', async () => {
  const { session, actions, plans } = harness()
  for (const text of [
    'scroll down 0',
    '向下滚动 1201',
    'scroll up 10000',
    'scroll down -1',
    'click 1001,0',
    '移动 -1,2',
    'click 1,10000',
  ]) {
    await session.submit(text)
    assert.equal(session.state.phase, 'error', text)
    assert.equal(session.state.report.route, 'local')
  }
  assert.deepEqual(actions, [])
  assert.deepEqual(plans, [])
})

test('a follow-up is directional and expires at 15 seconds', () => {
  const previous = { time: 500, direction: -1 }
  for (const text of ['a little more', '再滚动一点']) {
    assert.deepEqual(quickPlan(text, desktop, previous, 15499), [{ name: 'scroll', dy: -200 }, done])
    for (const now of [499, 15500]) assert.equal(quickPlan(text, desktop, previous, now), null)
    assert.equal(quickPlan(text, desktop), null)
  }
})

test('only the last successful local scroll can seed the next request', async () => {
  const { session, plans, actions } = harness()
  await session.submit('向上滚动', { voice: true })
  await session.submit('a bit more')
  assert.deepEqual(actions, [
    { name: 'scroll', dy: -380 },
    { name: 'scroll', dy: -200 },
  ])
  assert.equal(session.state.report.route, 'local')
  assert.deepEqual(session.state.report.requests, [])
  assert.deepEqual(plans, [])
  await session.submit('clear marks')
  await session.submit('再滚一点')
  assert.equal(session.state.report.route, 'vision')
  assert.deepEqual(
    plans.map(({ goal, memory }) => [goal, memory]),
    [['再滚一点', []]],
  )
  await session.submit('scroll down')
  session.stop()
  await session.submit('a bit more')
  assert.equal(plans.length, 2)
})

test('the model never receives local scroll history, and its own scroll cannot seed a shortcut', async () => {
  const requests = []
  const { session, actions } = harness(
    {},
    {
      plan: (task) => {
        requests.push(task)
        return requests.length === 1 ? [{ name: 'scroll', dy: -300 }, done] : [done]
      },
    },
  )
  await session.submit('scroll down')
  await session.submit('scroll up if the list is open')
  await session.submit('a little more')
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[0].memory, [])
  assert.equal(requests[0].previous, undefined)
  assert.deepEqual(
    actions.map((a) => a.dy),
    [380, -300],
  )
})

test('a missing or expired offline follow-up never defaults to scrolling down', async () => {
  const { session, actions } = harness({ mode: 'local' })
  for (const previous of [null, { direction: -1, time: performance.now() - 15001 }]) {
    session.scroll = previous
    await session.submit('scroll a little more')
    assert.equal(session.state.phase, 'error')
  }
  assert.deepEqual(actions, [])
})

test('fast commands honor guide mode, separate click consent and stale approval IDs', async () => {
  const { session, plans, actions } = harness({ guide: true })
  await session.submit('click 10,20')
  assert.equal(session.state.phase, 'error')
  await session.submit('圈出 10,20')
  assert.equal(actions[0].name, 'mark')
  session.config.guide = false
  const first = session.submit('click 10,20')
  assert.equal(session.state.phase, 'review')
  const stale = session.state.id
  session.config.fastClicks = true
  const second = session.submit('new tab')
  await first
  session.review(stale, true)
  assert.equal(session.state.phase, 'review')
  assert.equal(actions.length, 1)
  session.review(session.state.id, true)
  await second
  await session.submit('click 10,20')
  assert.deepEqual(actions.slice(1), [
    { name: 'key', key: 'primary+t' },
    { name: 'click', x: 10, y: 20 },
  ])
  assert.deepEqual(plans, [])
  assert.deepEqual(session.memory, [])
})

test('quoted OCR targets stay local, require review, and fail closed on ambiguity', async () => {
  assert.deepEqual(quickPlan('circle "“Version 1,2”"', { ...desktop, localOcr: true })[0], {
    name: 'locate',
    gesture: 'mark',
    label: '“Version 1,2”',
  })
  assert.throws(() => quickPlan('click "  "', { ...desktop, localOcr: true }))
  const button = { text: 'Save; then close', x: 500, y: 500, width: 150, height: 40 }
  let labels = [button]
  const { session, plans, actions } = harness(
    { localOcr: true, fastClicks: true },
    { locate: (a) => resolveLabel(a, labels) },
  )
  const task = session.submit('点击「Save; then close」')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(session.state.phase, 'review')
  assert.match(session.state.review, /Save; then close/)
  session.review(session.state.id, false)
  await task
  labels = [button, button]
  await session.submit('click "Save; then close"')
  assert.equal(session.state.phase, 'error')
  assert.match(session.state.text, /多个/)
  assert.deepEqual(actions, [])
  assert.deepEqual(plans, [])
})

test('takeover during a local click never replays it or sends it to the model on resume', async () => {
  const hold = Promise.withResolvers()
  let clicks = 0
  const { session, plans } = harness(
    { fastClicks: true },
    {
      perform: () => {
        clicks++
        return hold.promise
      },
    },
  )
  const pending = session.submit('click 500,500')
  assert.equal(session.state.phase, 'running')
  session.takeOver()
  hold.resolve()
  await pending
  await session.resume()
  assert.equal(session.state.phase, 'idle')
  assert.equal(clicks, 1)
  assert.deepEqual(plans, [])
})

test('polite scrolling, find-in-page and tab shortcuts stay on device', async () => {
  const { session, actions, plans } = harness()
  const cases = [
    ['could you scroll down please?', 380],
    ['please scroll the page up a bit', -200],
    ['能不能帮我向下滚一点？', 200],
    ['请向下滚动', 380],
    ['麻烦你把页面往上滚 250 像素', -250],
    ['请帮我在本页查找', 'primary+f'],
    ['find on page', 'primary+f'],
    ['search this page', 'primary+f'],
    ['新建一个标签页', 'primary+t'],
    ['切换到下一个标签页', 'primary+tab'],
    ['go to the previous tab', 'primary+shift+tab'],
    ['滚动到页面底部', 'end'],
    ['向上翻页', 'pageup'],
    ['bold the selection', 'primary+b'],
    ['加粗', 'primary+b'],
  ]
  for (const [prompt, expected] of cases) {
    const pending = session.submit(prompt, { voice: true })
    const key = typeof expected === 'string'
    if (key) {
      assert.equal(session.state.phase, 'review', prompt)
      session.review(session.state.id, true)
    }
    await pending
    assert.equal(session.state.phase, 'done', prompt)
    assert.equal(session.state.report.route, 'local', prompt)
    assert.deepEqual(session.state.report.requests, [])
    assert.deepEqual(
      actions.pop(),
      key ? { name: 'key', key: expected } : { name: 'scroll', dy: expected },
      prompt,
    )
  }
  assert.deepEqual(actions, [])
  assert.deepEqual(plans, [])
  session.config.guide = true
  await session.submit('请向下滚动')
  assert.equal(session.state.phase, 'error')
  assert.deepEqual(actions, [])
  assert.deepEqual(plans, [])
})

test('polite wording does not swallow conditions, negation, questions, or multiple actions', () => {
  for (const prompt of [
    'could you scroll down if the menu is open?',
    'please do not scroll down',
    'please scroll down then undo',
    'scroll down?',
    '请向上滚动，先别动',
    '请向下滚动，如果有菜单',
    '查找？',
    'find on page "a phrase"',
    '打开计算器',
    'zoom in',
  ])
    assert.equal(quickPlan(prompt, desktop), null, prompt)
})
