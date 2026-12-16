import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expectedSteps } from '../tools/benchmark-browser-targets.mjs'
import { summarize } from '../tools/benchmark-browser-results.mjs'

test('browser benchmark limits approvals to distinct in-scope navigation targets', () => {
  assert.deepEqual(
    expectedSteps('todos').map((s) => s.href),
    ['active', 'completed', ''].map((s) => 'https://demo.playwright.dev/todomvc/#/' + s),
  )
  assert.deepEqual(
    expectedSteps('settings', 'Languages, Appearance').map((s) => s.href),
    ['languages', 'appearance'].map((s) => 'chrome://settings/' + s),
  )
  for (const args of [
    ['todos', 'All'],
    ['todos', 'Active,Active'],
    ['todos', 'constructor'],
    ['todos', 'Active,delete'],
    ['settings', 'reset'],
    ['settings', 'System,Appearance,Languages,Performance'],
    ['constructor'],
  ])
    assert.throws(() => expectedSteps(...args))
})

test('browser probe never opens a browser without an explicit private display', () => {
  const script = fileURLToPath(new URL('../tools/benchmark-browser.mjs', import.meta.url))
  assert.throws(
    () =>
      execFileSync(process.execPath, [script, '--probe', '--browser', 'not-a-real-browser'], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, DISPLAY: ':99' },
        stdio: 'pipe',
      }),
    (error) => error.status === 1 && JSON.parse(error.stdout).stage === 'private Xvfb required',
  )
})

function sample() {
  const sequence = ['Active', 'Completed']
  return {
    report: {
      sequence,
      steps: sequence.map((label) => ({ label })),
      stage: 'checked',
      brain: 'single',
      timings: {},
    },
    audio: { packets: 210, voiced: 170, firstVoice: 1000, lastVoice: 3000 },
    trace: {
      reviews: [
        { proposal: 1540, approval: 1580 },
        { proposal: 3150, approval: 3180 },
      ],
      dispatches: [1600, 3200],
      times: { endpoint: 3060, result: 3490 },
      results: 1,
      result: 'done',
      audioEnded: true,
    },
    events: sequence.map((target, i) => ({ target, trusted: true, at: i === 0 ? 1650 : 3250 })),
    verified: [1680, 3300],
  }
}

function score({ report, audio, trace, events, verified }) {
  summarize(report, audio, trace, events, verified)
  return report
}

test('only trusted browser clicks establish in-speech execution, measured against audible PCM', () => {
  const run = sample()
  let report = score(run)
  assert.equal(report.completed, true)
  assert.equal(report.clickedBeforeSpeechEnd, true)
  assert.equal(report.fromLastVoiceMs.click, -1350)
  assert.equal(report.fromLastVoiceMs.result, 490)
  assert.equal(report.steps[1].fromLastVoiceMs.verified, 300)
  assert.equal(report.taskMs, 2300)
  const after = sample()
  after.audio.lastVoice = 1630
  report = score(after)
  assert.equal(report.completed, true)
  assert.equal(report.clickedBeforeSpeechEnd, false)
  assert.equal(report.fromLastVoiceMs.click, 20)
  const untrusted = sample()
  untrusted.events[0].trusted = false
  assert.equal(score(untrusted).clickedBeforeSpeechEnd, false)
})

test('dual results require a second visual check per action', () => {
  const run = sample()
  run.report.brain = 'dual'
  run.report.timings.visualReviewer = [420]
  assert.equal(score(run).completed, false)
  run.report.timings.visualReviewer.push(380)
  assert.equal(score(run).completed, true)
  assert.equal(run.report.visualReviewerCalls, 2)
})

test('a done message alone cannot validate browser task completion', () => {
  for (const change of [
    (run) => run.events.push(run.events[1]),
    (run) => (run.events[0].trusted = false),
    (run) => (run.events[0].at = 1520),
    (run) => (run.events[1].target = 'Active'),
    (run) => run.verified.pop(),
    (run) => run.trace.reviews.pop(),
    (run) => run.trace.dispatches.push(3380),
    (run) => (run.trace.audioEnded = false),
    (run) => (run.audio.voiced = 0),
    (run) => run.trace.results++,
  ]) {
    const run = sample()
    change(run)
    assert.equal(score(run).completed, false)
  }
})
