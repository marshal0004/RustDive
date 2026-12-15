// Exactly one utterance may submit a task. A partial is only a local hint.
// Keep its identity after commit so a late withdrawal can stop that same task.
export class SpeechTurns {
  constructor({ preview, takeover, transcript, submit, stop, timing }) {
    Object.assign(this, { preview, takeover, transcript, submit, stop, timing })
  }

  begin(hints) {
    this.reset()
    this.takeover()
    const turn = (this.current = { start: performance.now(), committed: false, hints })
    // Some providers only transcribe after speech ends. An installed local
    // decoder can preview during speech, but can never finalize a cloud turn.
    hints?.start((text) => {
      if (turn.hints) this.partial(text, turn, true)
    })
    return turn
  }

  releaseHints(turn) {
    const hints = turn.hints
    turn.hints = null
    hints?.stop()
  }

  partial(text, turn, localHint = false) {
    if (!turn || turn !== this.current || turn.committed) return
    if (!localHint) this.releaseHints(turn)
    if (!turn.heard) {
      this.timing('firstPartial', turn.start)
      turn.heard = true
    }
    this.transcript(text, false)
    this.preview.partial(text)
  }

  finish(turn, text) {
    if (!turn || turn !== this.current || turn.committed) return
    turn.committed = true
    this.releaseHints(turn)
    this.preview.cancel()
    this.transcript('', true)
    this.timing('speechEndpoint', turn.start)
    this.submit(text)
  }

  cancel(turn) {
    if (!turn || turn !== this.current) return
    this.reset()
    if (turn.committed) this.stop()
  }

  reset() {
    if (!this.current) return
    this.releaseHints(this.current)
    this.current = null
    this.preview.cancel()
    this.transcript('', true)
  }
}

// Background video is best effort. A new turn may sample immediately, even
// if the old renderer request cannot be interrupted inside the compositor.
export class FrameSampler {
  cancel() {
    this.active?.abort()
    this.active = null
  }

  async sample({ wants, capture, deliver, fault, focus }) {
    if (this.active || !wants()) return
    const job = (this.active = new AbortController())
    try {
      const target = focus()
      const image = await capture(job.signal)
      if (!job.signal.aborted && wants() && focus() === target) deliver(image)
    } catch {
      if (!job.signal.aborted && wants()) fault()
    } finally {
      if (this.active === job) this.active = null
    }
  }
}
