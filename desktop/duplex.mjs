import { cancelled, unfinished } from './voice-intent.mjs'

// Exactly one utterance may submit a task. A draft can prepare but never submit.
// Keep its identity after commit so a late withdrawal can stop that same task.
export class SpeechTurns {
  constructor({ preview, takeover, transcript, submit, stop, timing, prepare, incomplete, createFlow }) {
    Object.assign(this, {
      preview,
      takeover,
      transcript,
      submit,
      stop,
      timing,
      prepare,
      incomplete,
      createFlow,
    })
  }

  begin(hints) {
    this.reset()
    this.takeover()
    const turn = (this.current = { start: performance.now(), committed: false, hints })
    turn.draft = this.prepare?.(turn)
    turn.flow = this.createFlow?.(turn)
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

  // Keep the same draft budget across an ASR endpoint that splits an
  // unfinished sentence. Never dispatch a dangling "click" or "and then".
  local(text, final) {
    const turn = this.current && !this.current.committed ? this.current : this.begin()
    clearTimeout(turn.wait)
    if (turn.draft && final && cancelled(text.trim())) {
      this.reset()
      return this.stop()
    }
    if (turn.prefix) {
      const gap = /[a-z]$/i.test(turn.prefix) && /^[a-z]/i.test(text) ? ' ' : ''
      text = turn.prefix + gap + text
    }
    if (!final) return this.partial(text, turn)
    if (turn.draft && unfinished(text)) {
      turn.prefix = text.replace(/[。.!！]$/, '')
      turn.wait = setTimeout(() => {
        if (turn !== this.current || turn.committed) return
        this.reset()
        this.incomplete?.()
      }, 1200)
      return
    }
    this.finish(turn, text)
  }

  partial(text, turn, localHint = false, source = 'asr') {
    if (!turn || turn !== this.current || turn.committed) return
    if (!localHint) this.releaseHints(turn)
    if (!turn.heard) {
      this.timing('firstPartial', turn.start)
      turn.heard = true
    }
    this.transcript(text, false)
    turn.flow?.update(text, localHint ? 'hint' : source)
    if (turn.flow?.started || turn.flow?.closed) return
    if (turn.draft) turn.draft.partial(text, localHint)
    else this.preview.partial(text)
  }

  finish(turn, text) {
    if (!turn || turn !== this.current || turn.committed) return
    turn.committed = true
    this.releaseHints(turn)
    turn.draft?.seal(text)
    this.preview.cancel()
    this.transcript('', true)
    this.timing('speechEndpoint', turn.start)
    turn.flow?.finish(text)
    if (turn.flow?.started || turn.flow?.closed) return
    this.submit(text)
  }

  cancel(turn) {
    if (!turn || turn !== this.current) return
    this.reset()
    if (turn.committed || turn.flow?.started) this.stop()
  }

  reset() {
    if (!this.current) return
    clearTimeout(this.current.wait)
    this.releaseHints(this.current)
    this.current.flow?.cancel()
    this.current.draft?.cancel()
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
