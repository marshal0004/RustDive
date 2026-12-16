import assert from 'node:assert/strict'
import test from 'node:test'
import { withActionFeedback } from '../desktop/action-stream.mjs'
import { Session, defaults } from '../src/session.mjs'

const click = { name: 'click', x: 362, y: 167 }
const flush = () => new Promise((resolve) => setImmediate(resolve))

for (const mode of ['approved', 'veto', 'truncated', 'takeover']) {
  test('a streamed candidate overlaps target verification but cannot authorize input: ' + mode, async () => {
    const tail = Promise.withResolvers()
    const log = []
    let streamSignal
    const session = new Session(
      {
        focusToken: () => 1,
        plan(task, signal) {
          task.observe({ hash: task.rounds })
          if (task.rounds > 1) return [{ name: 'done', text: 'ok' }]
          const verify = async (_a, s) => {
            streamSignal = s
            log.push('verify')
            if (mode === 'veto') throw Error('wrong target')
          }
          task.setReviewer(verify)
          task.streamReviewer = verify
          return withActionFeedback(
            async (view) => {
              view.onStreamAction(click, 0)
              await tail.promise
              if (mode === 'truncated') throw Error('truncated')
              return [click]
            },
            (run) => run(task, 'image', signal),
            signal,
            { current: () => true, paint: (a) => log.push(a.name) },
          )
        },
        perform() {
          log.push('dispatch')
        },
      },
      (state) => {
        if (state.phase === 'review') {
          log.push('review')
          queueMicrotask(() => session.review(state.id, true))
        }
      },
    )
    Object.assign(session.config, { mode: 'vision', brain: 'dual', desktop: true, quick: false })
    const running = session.submit('look up this panel')
    await flush()
    assert.deepEqual(log, ['mark', 'verify'])
    assert.equal(session.approval, null)
    if (mode === 'takeover') session.takeOver()
    tail.resolve()
    await running
    assert.equal(log.filter((v) => v === 'verify').length, 1)
    assert.equal(log.filter((v) => v === 'clearPreview').length, 1)
    assert.equal(log.includes('review'), mode === 'approved' || mode === 'veto')
    assert.equal(log.includes('dispatch'), mode === 'approved')
    if (mode === 'takeover' || mode === 'truncated') assert.ok(streamSignal.aborted)
  })
}

test('a retried plan retires the speculative check, and only the last matching frame can bind', async () => {
  const signal = new AbortController().signal
  const checks = [],
    previews = []
  let bound
  const task = {
    config: defaults,
    streamReviewer: (a, s) => checks.push(s),
    setReviewer: (fn) => (bound = fn),
  }
  const final = { ...click, x: 450 }
  await withActionFeedback(
    async (view, frame) => {
      const a = frame === 'old' ? click : final
      view.onStreamAction(a, 0)
      return [a]
    },
    async (run) => {
      await run(task, 'old', signal)
      return run(task, 'new', signal)
    },
    signal,
    { current: () => true, paint: (a) => previews.push(a.name) },
  )
  assert.deepEqual(previews, ['mark', 'clearPreview', 'mark', 'clearPreview'])
  assert.deepEqual(
    checks.map((x) => x.aborted),
    [true, false],
  )
  await assert.rejects(bound(click, signal), /目标已变化/)
  await bound(final, signal)
})

test('guide marks arrive in order and clear on an aborted stream; late callbacks cannot paint again', async () => {
  const ctl = new AbortController()
  const events = []
  await assert.rejects(
    withActionFeedback(
      async (view) => {
        view.onStreamAction({ name: 'mark', x: 10, y: 22, label: 'untrusted' }, 0)
        view.onStreamAction({ name: 'arrow', x: 12, y: 45 }, 1)
        ctl.abort()
        view.onStreamAction({ name: 'mark', x: 25, y: 68 }, 2)
        return []
      },
      (run) => run({ config: { guide: true } }, 'image', ctl.signal),
      ctl.signal,
      {
        current: () => true,
        paint: (a) => events.push(a),
      },
    ),
    { name: 'AbortError' },
  )
  assert.deepEqual(
    events.map((x) => x.name),
    ['mark', 'arrow', 'clearPreview'],
  )
  assert.ok(events[0].preview && !events[0].label)
})

test('no early target display when the focused window has changed', async () => {
  const ctl = new AbortController()
  const events = []
  const result = await withActionFeedback(
    async (view) => {
      view.onStreamAction(click, 0)
      return [click]
    },
    (run) => run({ config: defaults }, 'image', ctl.signal),
    ctl.signal,
    {
      current: () => false,
      paint: (a) => events.push(a),
    },
  )
  assert.deepEqual(events, [])
  assert.deepEqual(result, [click])
})
