import { voiceLabel } from './voice-intent.mjs'
import { compareEvidence, inspectTarget } from './capture.mjs'

// Read-only vocabulary. A label is never itself an instruction and neither
// a model-supplied action nor an arbitrary string may leave the index.
const ttl = 30_000
const key = (value) => value.normalize('NFKC').trim().replace(/ +/g, ' ').toLowerCase()

function direct(text) {
  const unit = voiceLabel(text)
  if (!unit || unit.desired || !['click', 'mark'].includes(unit.gesture)) return null
  return ['title', 'reset'].includes(unit.target) ? null : unit
}

export function candidates(rows) {
  if (!Array.isArray(rows) || rows.length > 16) return []
  const valid = []
  const counts = new Map()
  for (const row of rows) {
    if (typeof row?.label !== 'string' || row.label.length > 64) continue
    const raw = row.label.normalize('NFKC').trim().replace(/ +/g, ' ')
    if (raw.length > 32 || !/^[\p{L}][\p{L}\p{M}0-9 -]*$/u.test(raw)) continue
    // Preserve camel case for sensitive words (e.g. PayNow). Count even
    // malformed or decorated duplicates such as "Home" and "Home button":
    // spoken commands strip articles and suffixes before matching.
    const unit = direct('Click ' + raw)
    const label = key(unit?.label ?? raw)
    counts.set(label, (counts.get(label) ?? 0) + 1)
    if (!unit || key(raw) !== label) continue
    if (![row.x, row.y].every((n) => Number.isInteger(n) && n > 0 && n < 1000)) continue
    valid.push({ label, x: row.x, y: row.y })
  }
  return valid.filter((u) => counts.get(u.label) === 1)
}

export class ControlIndex {
  #job
  constructor({ capture, read, describe, focus, now = () => performance.now(), trace = () => {} }) {
    Object.assign(this, { capture, read, describe, focus, now, trace })
  }

  clear() {
    const job = this.#job
    this.#job = undefined
    if (!job) return
    clearTimeout(job.timer)
    job.controller.abort()
  }

  #current(job) {
    if (this.#job !== job) return false
    if (this.now() - job.start < ttl && this.focus() === job.owner) return true
    this.clear()
    return false
  }

  async warm() {
    this.clear()
    const controller = new AbortController()
    const job = { controller }
    this.#job = job
    try {
      job.start = this.now()
      job.timer = setTimeout(() => {
        if (this.#job === job) this.clear()
      }, ttl)
      job.timer.unref?.()
      job.owner = this.focus()
      if (!job.owner) throw Error()
      const frame = await this.capture(controller.signal)
      if (!this.#current(job)) return
      job.evidence = this.describe(frame)
      if (!job.evidence) throw Error()
      const rows = await this.read(frame, controller.signal)
      if (!this.#current(job)) return
      job.rows = candidates(rows)
      if (!job.rows.length) throw Error()
      this.trace('prelocationReady', this.now() - job.start)
      this.trace('prelocationCount', job.rows.length)
    } catch {
      if (this.#job === job) this.clear()
    }
  }

  // A preview may skip a redundant request. Only lookup() verifies pixels
  // and returns a proposal, and a click still requires manual approval.
  hasCandidate(text) {
    return !!this.#match(text, false)
  }

  matchesFrame(text, frame) {
    return !!this.#match(text, true, frame)
  }

  #match(text, verify, frame, record = false) {
    const job = this.#job
    if (!job?.rows) return null
    const miss = (reason) => {
      if (record) this.trace('prelocation' + reason, this.now() - job.start)
      return null
    }
    try {
      if (!this.#current(job)) return null
      const unit = direct(text)
      if (!unit) return miss('Unsupported')
      const label = key(unit.label)
      const point = job.rows.find((r) => label === r.label)
      if (!point) return miss('Unknown')
      if (verify) {
        const current = this.describe(frame)
        // A small update elsewhere can leave this control intact. Never
        // cross navigation, a moved target or a foreground switch.
        if (!inspectTarget(job.evidence, current, point)) return miss('TargetChanged')
        if (compareEvidence(job.evidence, current, point).body) return miss('SceneChanged')
        if (record) this.trace('prelocationHit', this.now() - job.start)
      }
      return { unit, point }
    } catch {
      if (this.#job === job) this.clear()
      return null
    }
  }

  lookup(text, frame) {
    const match = this.#match(text, true, frame, true)
    if (!match) return null
    const {
      unit,
      point: { x, y },
    } = match
    return unit.gesture === 'click'
      ? { name: 'click', x, y, review: 'Voice · ' + unit.label }
      : { name: 'mark', x, y, label: unit.label }
  }
}
