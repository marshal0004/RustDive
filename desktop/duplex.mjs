import { cancelled, unfinished } from './voice-intent.mjs'

// Exactly one utterance may submit a task. A draft can prepare but never submit.
// Keep its identity after commit so a late withdrawal can stop that same task.
export class SpeechTurns {
  constructor({ preview, takeover, transcript, submit, stop, timing, prepare, incomplete, createFlow, classify, holdInput }) {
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
      classify,
      holdInput,
    })
  }

  begin() {
    this.reset(true)
    const assess = this.classify?.()
    if (!assess) this.takeover()
    const turn = (this.current = { start: performance.now(), committed: false, assess })
    turn.draft = this.prepare?.(turn)
    turn.flow = this.createFlow?.(turn)
    return turn
  }

  // Keep the same draft budget across an ASR endpoint that splits an
  // unfinished sentence. Never dispatch a dangling "click" or "and then".
  local(text, final) {
    const turn = this.current && !this.current.committed ? this.current : this.begin()
    clearTimeout(turn.wait)
    if (!turn.assess && turn.draft && final && cancelled(text.trim())) {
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
        this.incomplete?.(turn)
      }, 1200)
      return
    }
    this.finish(turn, text)
  }

  partial(text, turn) {
    if (!turn || turn !== this.current || turn.committed) return
    if (!turn.heard) {
      this.timing('firstPartial', turn.start)
      turn.heard = true
    }
    this.transcript(text, false)
    if (turn.assess && !turn.flow?.started) {
      // The local preview can track speech while the fast model checks if a
      // stable clause can enter the existing planner. No action is authorized.
      if (turn.assessmentText !== text) {
        turn.assessmentText = text
        this.check(turn, text, false)
      }
      return
    }
    this.preparePartial(turn, text)
  }

  preparePartial(turn, text) {
    turn.flow?.update(text)
    if (turn.flow?.started || turn.flow?.closed) return
    if (turn.draft) turn.draft.partial(text)
    else this.preview.partial(text)
  }

  finish(turn, text) {
    if (!turn || turn !== this.current || turn.committed) return
    turn.committed = true
    clearTimeout(turn.wait)
    if (turn.assess) {
      turn.flow?.freeze()
      if (turn.flow?.started) turn.flow.hold = true
      turn.release = this.holdInput?.()
      return this.check(turn, text, true)
    }
    this.commit(turn, text)
  }

  async check(turn, text, final) {
    turn.decision?.abort()
    const job = (turn.decision = new AbortController())
    try {
      const result = await turn.assess(text, final, job.signal, turn.draft?.activity)
      if (job.signal.aborted || turn !== this.current) return
      if (final) {
        if (result === 'start') return this.commit(turn, text)
        if (turn.flow?.started && (result === 'background' || result === 'unknown')) turn.flow.reject()
        else turn.flow?.cancel()
        turn.draft?.cancel()
        this.preview.cancel()
        this.transcript('', true)
        if (result !== 'background') this.submit(text, result)
        return
      }
      if (result === 'start' && !turn.committed) this.preparePartial(turn, text)
    } catch {
      if (!job.signal.aborted && turn === this.current && final) {
        turn.flow?.reject()
        turn.draft?.cancel()
        this.preview.cancel()
        this.transcript('', true)
        this.incomplete?.(turn)
      }
    } finally {
      if (final) turn.release?.()
    }
  }

  commit(turn, text) {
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

  reset(preserveFinalFlow = false) {
    if (!this.current) return
    clearTimeout(this.current.wait)
    this.current.decision?.abort()
    this.current.release?.()
    if (!preserveFinalFlow || !this.current.flow?.ended) this.current.flow?.cancel()
    this.current.draft?.cancel()
    this.current = null
    this.preview.cancel()
    this.transcript('', true)
  }
}
