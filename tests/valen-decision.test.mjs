import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig, modelMenu, selectModel } from '../desktop/config.mjs'
import { planValen } from '../desktop/valen-decision.mjs'
import { needsReview } from '../src/actions.mjs'
import { Session } from '../src/session.mjs'

const IMAGE = 'data:image/jpeg;base64,AAAA'

test('Valen-Decision config is keyless by default, trims /v1/decisions URLs, and isolates secrets', () => {
  const cfg = loadConfig('/missing', {})
  assert.equal(selectModel(cfg, 'valen').model, 'valen-2b')
  assert.equal(selectModel(cfg, 'valen').valenKey, '')
  assert.equal(selectModel(cfg, 'valen').valenUrl.href, 'https://api.valen-team.workers.dev/v1/decisions')
  assert.equal(modelMenu(cfg).valen.endpoint, 'https://api.valen-team.workers.dev')

  const custom = loadConfig('/missing', {
    VALEN_API_URL: '  http://127.0.0.1:8080/v1/decisions/  ',
    VALEN_MODEL: 'valen-0.8b',
    VALEN_API_KEY: 'valen-secret',
  })
  assert.equal(selectModel(custom, 'valen').model, 'valen-0.8b')
  assert.equal(selectModel(custom, 'valen').valenKey, 'valen-secret')
  assert.equal(selectModel(custom, 'valen').valenUrl.href, 'http://127.0.0.1:8080/v1/decisions')
  assert.doesNotMatch(JSON.stringify(modelMenu(custom)), /valen-secret/)
})

test('planValen runs full 2-round Session flow (click + post-action verification) without repeating clicks', async () => {
  const provider = selectModel(loadConfig('/missing', {}), 'valen')
  const performed = []
  const states = []
  let round = 0
  let frameHash = 'before-click'

  const session = new Session(
    {
      async plan(task, signal) {
        round++
        task.observe({ hash: frameHash })
        return planValen(provider, task, IMAGE, signal, async (_url, init) => {
          const body = JSON.parse(init.body)
          if (round === 1) {
            assert.equal(body.questions.length, 3)
            return {
              ok: true,
              json: async () => ({
                model: 'valen-2b',
                answers: [
                  { name: 'target', type: 'bbox', bbox: [0.88, 0.04, 0.94, 0.1], point: [0.91, 0.07], confidence: 0.94 },
                  { name: 'intent', type: 'choice', choice: 'click', probabilities: { click: 0.95 } },
                  { name: 'risky', type: 'predicate', probability: 0.08 },
                ],
                usage: { input_tokens: 420, output_tokens: 0 },
              }),
            }
          }
          assert.equal(body.questions.length, 1)
          assert.equal(body.questions[0].name, 'completed')
          return {
            ok: true,
            json: async () => ({
              model: 'valen-2b',
              answers: [{ name: 'completed', type: 'predicate', probability: 0.96 }],
            }),
          }
        })
      },
      async perform(a) {
        performed.push(a)
        frameHash = 'after-click'
      },
    },
    (s) => states.push(s),
  )
  session.config = { ...session.config, desktop: true, mode: 'vision', modelSlot: 'valen', fastClicks: true }

  await session.submit('Click the settings gear')
  assert.equal(round, 2)
  assert.equal(performed.length, 1)
  assert.equal(performed[0].name, 'click')
  assert.equal(performed[0].x, 910)
  assert.equal(performed[0].y, 70)
  assert.equal(states.at(-1).phase, 'done')
})

test('planValen fails closed on high/missing risk, malformed boxes, and unknown intent', async () => {
  const provider = selectModel(loadConfig('/missing', {}), 'valen')
  const signal = new AbortController().signal

  const highRisk = await planValen(provider, { goal: 'Click Delete', config: { desktop: true } }, IMAGE, signal, async () => ({
    ok: true,
    json: async () => ({
      answers: [
        { name: 'target', type: 'bbox', bbox: [0.4, 0.5, 0.6, 0.56], point: [0.5, 0.53], confidence: 0.91 },
        { name: 'intent', type: 'choice', choice: 'click' },
        { name: 'risky', type: 'predicate', probability: 0.96 },
      ],
    }),
  }))
  assert.equal(highRisk[0].review, 'Valen · Risk 96%')
  assert.equal(needsReview(highRisk[0], { desktop: true, fastClicks: true }), true)

  // Missing risk probability must fail closed (require review) even when fastClicks is on.
  const missingRisk = await planValen(provider, { goal: 'Click Save', config: { desktop: true } }, IMAGE, signal, async () => ({
    ok: true,
    json: async () => ({
      answers: [
        { name: 'target', type: 'bbox', bbox: [0.4, 0.5, 0.6, 0.56], point: [0.5, 0.53], confidence: 0.91 },
        { name: 'intent', type: 'choice', choice: 'click' },
      ],
    }),
  }))
  assert.equal(missingRisk[0].review, 'Valen · Risk unknown')
  assert.equal(needsReview(missingRisk[0], { desktop: true, fastClicks: true }), true)

  // Out-of-range pixel bbox (> 1) and inverted bbox must fail closed instead of clamping to an edge.
  for (const badBox of [
    { bbox: [400, 500, 600, 560], point: [500, 530] },
    { bbox: [0.6, 0.5, 0.4, 0.56], point: [0.5, 0.53] },
    { bbox: [0, 0, NaN, 1], point: [0.5, 0.5] },
  ]) {
    const out = await planValen(provider, { goal: 'Click button', config: { desktop: true } }, IMAGE, signal, async () => ({
      ok: true,
      json: async () => ({
        answers: [
          { name: 'target', type: 'bbox', ...badBox, confidence: 0.95 },
          { name: 'intent', type: 'choice', choice: 'click' },
          { name: 'risky', type: 'predicate', probability: 0.1 },
        ],
      }),
    }))
    assert.deepEqual(out.map((a) => a.name), ['done'])
  }

  // Missing/unknown intent must fail closed rather than defaulting to click.
  const badIntent = await planValen(provider, { goal: 'Do something', config: { desktop: true } }, IMAGE, signal, async () => ({
    ok: true,
    json: async () => ({
      answers: [
        { name: 'target', type: 'bbox', bbox: [0.2, 0.2, 0.4, 0.4], point: [0.3, 0.3], confidence: 0.9 },
        { name: 'intent', type: 'choice', choice: 'unknown' },
        { name: 'risky', type: 'predicate', probability: 0.1 },
      ],
    }),
  }))
  assert.deepEqual(badIntent.map((a) => a.name), ['done'])
})

test('planValen handles Chinese mark safeguards and safe quoted type extraction', async () => {
  const provider = selectModel(loadConfig('/missing', {}), 'valen')
  const signal = new AbortController().signal
  const clickPayload = async () => ({
    ok: true,
    json: async () => ({
      answers: [
        { name: 'target', type: 'bbox', bbox: [0.2, 0.2, 0.4, 0.3], point: [0.3, 0.25], confidence: 0.92 },
        { name: 'intent', type: 'choice', choice: 'click' },
        { name: 'risky', type: 'predicate', probability: 0.05 },
      ],
    }),
  })

  // Chinese mark request must emit mark even if model returns intent=click.
  const zhMark = await planValen(provider, { goal: '圈出收藏按钮', config: { desktop: true, guide: false } }, IMAGE, signal, clickPayload)
  assert.equal(zhMark[0].name, 'mark')

  // Must NOT match "enter" inside "center".
  const centerClick = await planValen(provider, { goal: 'click center "Settings"', config: { desktop: true } }, IMAGE, signal, clickPayload)
  assert.deepEqual(centerClick.map((a) => a.name), ['click'])

  // Paired quotes extract apostrophe cleanly.
  const clickType = await planValen(provider, { goal: 'click search then type "don\'t stop"', config: { desktop: true } }, IMAGE, signal, clickPayload)
  assert.deepEqual(clickType.map((a) => a.name), ['click', 'type'])
  assert.equal(clickType[1].text, "don't stop")

  // Chinese quoted type works cleanly.
  const zhType = await planValen(provider, { goal: '点搜索框并输入“日落山脊”', config: { desktop: true } }, IMAGE, signal, clickPayload)
  assert.deepEqual(zhType.map((a) => a.name), ['click', 'type'])
  assert.equal(zhType[1].text, '日落山脊')
})
