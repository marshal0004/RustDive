import test from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../src/session.mjs'
import { action, needsReview, ocrTarget } from '../src/actions.mjs'
import { resolveLabel, verifyOcrClick } from '../desktop/ocr.mjs'
import { textPlan } from '../desktop/text-model.mjs'

const button = { x: 300, y: 450, width: 80, height: 40, text: 'Save draft' }
const replacement = { ...button, text: 'Delete draft' }
const moved = { ...button, x: 550 }
const command = { label: button.text, gesture: 'click' }
const controller = new AbortController()

async function modelClick(labels, click, controls) {
  return textPlan(
    { responses: 'https://example.invalid/v1/responses', token: 'test', model: 'test' },
    { goal: button.text, config: {}, memory: [], history: [], controls },
    labels,
    controller.signal,
    async () =>
      Response.json({
        choices: [{ message: { content: JSON.stringify({ actions: [click] }) } }],
      }),
  )
}

test('model OCR clicks bind to a unique observed label and cannot bypass approval', async () => {
  for (const name of ['click', 'rightClick', 'doubleClick']) {
    const [raw] = await modelClick([button], { name, target: 't0', x: 1, y: 2 })
    const a = action(raw)
    assert.equal(a[ocrTarget], button.text)
    assert.equal(a.x, button.x)
    assert.equal(needsReview(a, { desktop: true, fastClicks: true }), true)
    const [coords] = await modelClick([button], { name, x: button.x, y: button.y })
    assert.equal(coords[ocrTarget], button.text)
    await assert.rejects(modelClick([button], { name, x: 2, y: 3 }), /未找到/)
    await assert.rejects(modelClick([button, moved], { name, target: 't0' }), /多个/)
  }
  const [canvas] = await modelClick(null, { name: 'click', target: 'dusk' }, { dusk: button })
  assert.equal(canvas[ocrTarget], undefined)
  assert.equal(action({ ...canvas, ocrTarget: 'fake' })[ocrTarget], undefined)
})

test('local and model clicks stop when a reviewed target is replaced, moved or duplicated', async () => {
  const [model] = await modelClick([button], { name: 'click', target: 't0' })
  for (const raw of [resolveLabel(command, [button]), model]) {
    const a = action(raw)
    const verify = (labels) => verifyOcrClick(a, (cmd) => resolveLabel(cmd, labels), controller.signal)
    await verify([button])
    await verify([{ ...button, x: button.x + 1 }])
    await assert.rejects(verify([]), /未找到/)
    await assert.rejects(verify([replacement]), /未找到/)
    await assert.rejects(verify([moved, replacement]), /已移动/)
    await assert.rejects(verify([button, moved]), /多个/)
  }
})

test('takeover cancels a pending recheck even when the recognizer returns late', async () => {
  const started = Promise.withResolvers()
  const result = Promise.withResolvers()
  const dispatched = []
  const session = new Session(
    {
      locate: (cmd) => resolveLabel(cmd, [button]),
      async perform(a, cfg, signal) {
        await verifyOcrClick(
          a,
          () => {
            started.resolve()
            return result.promise
          },
          signal,
        )
        dispatched.push(a)
      },
    },
    () => {},
  )
  Object.assign(session.config, { desktop: true, localOcr: true, fastClicks: true })
  const pending = session.submit('click "Save draft" then type "draft"')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(session.state.phase, 'review')
  session.review(session.state.id, true)
  await started.promise
  session.takeOver()
  result.resolve(resolveLabel(command, [button]))
  await pending
  assert.equal(session.state.phase, 'paused')
  await session.resume()
  assert.equal(session.state.phase, 'idle')
  assert.match(session.state.text, /点击已中断/)
  assert.deepEqual(dispatched, [])
})
