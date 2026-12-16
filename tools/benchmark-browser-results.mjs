// The browser and Electron share one host clock. Negative offsets are
// intentional: they distinguish work during speech from work after speech.
export function summarize(report, audio, trace, events, verified) {
  const { reviews, dispatches } = trace
  const relative = (time) => (audio.voiced && time != null ? time - audio.lastVoice : null)
  const offsets = (times) =>
    Object.fromEntries(Object.entries(times).map(([name, time]) => [name, relative(time)]))
  report.pcm = { packets: audio.packets, voiced: audio.voiced, thresholdRms: 0.01 }
  report.outcome = trace.result ?? null
  if (trace.reason) report.reason = trace.reason
  report.requests = trace.requests ?? null
  report.reviews = reviews.length
  report.clicks = events.length
  report.visualReviewerCalls = report.timings.visualReviewer?.length ?? 0
  report.decisionTargetCalls = report.timings.decisionTarget?.length ?? 0
  report.fromLastVoiceMs = offsets({
    ...trace.times,
    firstVoice: audio.firstVoice,
    click: events[0]?.at,
    verified: verified[report.sequence.length - 1],
  })
  report.steps.forEach((step, i) => {
    const proposal = reviews[i]?.proposal
    const approval = reviews[i]?.approval
    const dispatch = dispatches[i]
    const event = events[i]
    const click = event?.at
    step.approvalWaitMs = approval == null ? null : approval - proposal
    step.fromLastVoiceMs = offsets({ proposal, approval, dispatch, click, verified: verified[i] })
    step.verified = !!(
      event?.trusted &&
      event.target === step.label &&
      (i === 0 ? audio.firstVoice : events[i - 1]?.at) <= proposal &&
      proposal <= approval &&
      approval <= dispatch &&
      dispatch <= click &&
      click <= verified[i]
    )
  })
  const count = report.sequence.length
  // A same-planner fallback may accompany an inconclusive target check, but
  // cannot stand in for a missing call to the selected decision provider.
  const fast = report.decider != null && report.decider !== 'planner'
  const reviewed = report.brain === 'dual'
    ? fast
      ? report.decisionTargetCalls >= count
      : report.visualReviewerCalls >= count && report.decisionTargetCalls === 0
    : !fast && report.visualReviewerCalls === 0 && report.decisionTargetCalls === 0
  report.clickedBeforeSpeechEnd = !!(
    audio.voiced &&
    trace.audioEnded &&
    report.steps[0]?.verified &&
    events[0].at < audio.lastVoice
  )
  report.completed = !!(
    report.stage === 'checked' &&
    trace.audioEnded &&
    audio.voiced &&
    trace.results === 1 &&
    trace.result === 'done' &&
    count === reviews.length &&
    count === events.length &&
    count === dispatches.length &&
    count === report.steps.length &&
    report.steps.every((s) => s.verified) &&
    reviewed
  )
  if (report.completed) {
    report.stage = 'passed'
    report.taskMs = verified.at(-1) - audio.firstVoice
  }
}
