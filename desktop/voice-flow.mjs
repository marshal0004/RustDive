import { cancelled, unfinished, voiceDraft, voiceLabel } from './voice-intent.mjs'

// A clause must fit the entire grammar. Arbitrary dictation, conditionals,
// quoted separators and an ambiguous "and" never open the input gate.
const boundary = /\s*[,，。.]?\s*(?:然后再?|接着|随后|(?:\band\s+)?\bthen\b)\s*[,，]?\s*/iu
const unsafe =
  /[「」“”"‘’？?;；\p{C}]|(?:如果|要是|先别|除非|不要|不想|等等|取消|停止|别点|并非|撤回|暂时|等一下|别再|只有|是否|的话|别动|改为|改成|换成|换为|不是)|\b(?:if|whether|unless|except|never|before|wait|without|not|don't|instead|actually|sorry|stop|cancel|until|maybe|ignore|or)\b/iu
const nextVerb =
  /^(?:请|帮我|点击|单击|点一下|圈出|标注|向[上下]|往[上下]|选中|选择|切换|打开|输入|查找|查看|把|再|(?:please|click|circle|mark|scroll|select|switch|open|type|find|show|choose)\b)/i
const strip = (s) =>
  s
    .trim()
    .replace(/[。.!！]$/, '')
    .trim()
const normalized = (s) => strip(s).replace(/\s+/g, ' ').toLowerCase()
const changed = () => Error('指令已更改，请核对已执行的步骤')
const uncertain = () => Error('无法确认后续步骤，请重新下令')
const correctionMarker = /(?:\bactually\b|\bcorrection\b|改成|改为|换成|换为)/iu
const reservation =
  /(?:没说|不要|不要了|不是|等我|先等|先不|还没|除非|假如|只要|等到|先停|再说|别|撤销|等会|不对|不想|当我|以后再)|\b(?:no|nope|only|when|once|after|provided|otherwise|but|pause|undo|hold on|never mind|nevermind|(?:did|do|does|should|could|would|ca|wo)n['’]?t)\b/iu

export function vetoSpeech(text) {
  return unsafe.test(text) || reservation.test(text) || cancelled(text)
}

// A self-repair only replaces the last explicit operation, never an already
// applied prefix. Keep unfamiliar free-form requests with the normal planner.
export function amendSpeech(text) {
  if (typeof text !== 'string' || text.length > 480 || cancelled(text)) return { text }
  const pieces = text.split(correctionMarker)
  if (pieces.length !== 2) return { text }
  const base = pieces[0]
    .trim()
    .replace(/[，,。.!！]$/, '')
    .trim()
  const suffix = pieces[1]
    .trim()
    .replace(/^[,，]\s*/, '')
    .replace(/\s+instead[.!]?$/i, '')
  const parts = base.split(boundary)
  const previous = voiceUnit(parts.at(-1))
  if (!previous || parts.length > 8 || unsafe.test(base) || parts.some((p) => !voiceUnit(p))) return { text }
  const replacement = voiceUnit(suffix)
  if (!replacement || replacement.gesture !== previous.gesture) return { text, pending: true, base }
  parts[parts.length - 1] = replacement.goal
  return { text: parts.join(/[\p{Script=Han}]/u.test(text) ? '，然后' : ' then '), revised: true }
}

export function voiceUnit(text) {
  const goal = strip(text)
  if (!goal || vetoSpeech(goal)) return null
  const wheel =
    /^(?:(?:please )?scroll (up|down)|(?:请)?(?:向|往)(上|下)(?:滚动|滚|翻)(?:一页|一点)?)$/i.exec(goal)
  if (wheel)
    return {
      goal,
      key: normalized(goal),
      gesture: 'scroll',
      dy: /^(up|上)$/i.test(wheel[1] || wheel[2]) ? -460 : 460,
    }
  const intent = voiceLabel(goal)
  if (!intent || ['reset', 'title'].includes(intent.target)) return null
  return { ...intent, goal }
}

export function splitSpeech(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 480 || vetoSpeech(text)) return null
  const parts = text.trim().split(boundary)
  if (parts.length < 2 || parts.length > 8 || parts.some((p) => !p.trim())) return null
  const units = parts.map(voiceUnit)
  const last = parts.at(-1)
  if (!units.at(-1) && !nextVerb.test(last)) return null
  if (units.slice(0, -1).some((u) => !u)) return null
  // Leave an open-ended final clause to the normal same-model planner.
  if (!units.at(-1)) units[units.length - 1] = { key: normalized(last), goal: last, gesture: 'other' }
  return units
}

export function supportsFlow(cfg) {
  return (
    cfg.incremental &&
    cfg.speed === 'fast' &&
    !cfg.instructions &&
    !cfg.verifyGoal &&
    cfg.mode === 'vision' &&
    !cfg.textOnly &&
    !cfg.localOcr
  )
}

// One utterance owns one Session and one monotonically advancing history.
// This object schedules work. Only Session can approve or dispatch it.
export class VoiceFlow {
  index = 0
  units = []
  completed = []
  ready = 0
  closed = false
  started = false
  ended = false
  constructor({ config, start, stop, stage, focus, canLocate, prepare }) {
    Object.assign(this, { config, start, stop, stage, focus, canLocate, prepare })
    this.origin = this.#readFocus()
  }

  #readFocus() {
    try {
      return this.focus()
    } catch {
      return undefined
    }
  }

  #sameFocus() {
    if (this.origin === undefined) return false
    return this.#readFocus() === this.origin
  }

  // An early unit can look like a whole command until its suffix arrives.
  // Only a finalized, standalone click qualifies for local completion.
  get confirmedSingle() {
    return !!(this.ended && this.finalText && this.sequence === false && !this.started && !this.closed)
  }

  canStart(unit) {
    if (!unit || (this.config.guide && unit.gesture !== 'mark')) return false
    if (!this.config.desktop) return !!unit.target && ['click', 'mark'].includes(unit.gesture)
    if (unit.gesture === 'scroll') return this.config.quick !== false
    // The step has a full boundary and a following verb by this point.
    // Unfamiliar labels require either fresh visual localization or an
    // explicitly enabled native route and manual approval of the target.
    return (
      ['mark', 'click'].includes(unit.gesture) &&
      !!(
        voiceDraft(unit.goal) ||
        (this.config.prelocate && this.canLocate?.(unit)) ||
        (this.config.continuous && unit.label && unit.gesture === 'click')
      )
    )
  }

  notify() {
    this.wake?.()
    this.wake = null
  }

  // A completed clause followed by a connector is enough to start a
  // read-only lookup. Dispatch still requires the next verb, stability,
  // foreground ownership, an identical image and the normal approvals.
  previewClause(text) {
    if (!this.prepare || this.started || typeof text !== 'string' || text.length > 480) return
    const parts = text.split(boundary)
    const first = parts.length > 1 && !vetoSpeech(text) && voiceUnit(parts[0])
    if (this.lookup && this.lookup.key !== first?.key) {
      this.lookup.controller.abort()
      this.lookup = null
    }
    if (this.attempted || first?.gesture !== 'click' || !this.canStart(first) || !this.#sameFocus()) return
    this.attempted = true
    const controller = new AbortController()
    const start = performance.now()
    const work = this.prepare(first, controller.signal)
    if (work) this.lookup = { ...work, controller, start, key: first.key }
  }

  claim(unit, hash) {
    const found = this.lookup
    if (!found) return
    if (
      found.key !== unit.key ||
      found.hash !== hash ||
      performance.now() - found.start > 2200 ||
      !this.#sameFocus()
    ) {
      found.controller.abort()
      this.lookup = null
      return
    }
    this.lookup = null
    this.inflight = found.controller
    return found
  }

  cancel() {
    this.lookup?.controller.abort()
    this.lookup = null
    this.inflight?.abort()
    this.inflight = null
    this.closed = true
    clearTimeout(this.timer)
    this.notify()
  }

  reject() {
    if (this.closed) return
    this.cancel()
    if (this.started) this.stop()
  }

  matches(units) {
    const current = this.issued ?? this.planning
    return (
      this.completed.every((u, i) => units?.[i]?.key === u.key) &&
      (!current || units?.[this.index]?.key === current.key)
    )
  }

  freeze() {
    clearTimeout(this.timer)
    this.key = undefined
    this.ready = this.index
    this.stable = undefined
  }

  update(text) {
    if (this.closed || this.ended) return
    this.previewClause(text)
    const edit = amendSpeech(text)
    if (edit.pending && !cancelled(text) && !vetoSpeech(text.split(correctionMarker)[1] || '')) {
      if (this.issued || this.planning) return this.reject()
      const prior = splitSpeech(edit.base)
      if (!this.matches(prior)) return this.reject()
      this.freeze()
      this.stage('revising')
      return
    }
    text = edit.text
    // A recognizer may split “button” at “but”. Suspend an in-flight
    // decision until the next packet disambiguates it. A real restriction,
    // changed prefix or ambiguous endpoint must still cancel the request.
    if (this.started && / but$/i.test(text)) {
      const preceding = splitSpeech(text.slice(0, -4))
      if (preceding && this.matches(preceding)) {
        if (!this.issued && !this.planning) return this.freeze()
        this.hold = true
        return
      }
    }
    if (this.hold) {
      this.hold = false
      this.notify()
    }
    // ASR often emits "then", "then c", "then click" over three
    // packets. Do not interpret the trailing partial as a revision to
    // an already sealed prefix, or as permission for the next step.
    const units = splitSpeech(text)
    if (!units && !vetoSpeech(text) && this.started) {
      const parts = text.split(boundary)
      if (parts.length >= 2 && parts.length <= 8 && this.matches(parts.map(voiceUnit))) {
        const kept = parts.slice(0, -1).map(voiceUnit)
        if (this.key && this.units.slice(0, -1).every((unit, i) => unit.key === kept[i]?.key)) return
        this.freeze()
        return
      }
    }
    if (!this.matches(units)) return this.reject()
    const prefix = []
    if (units)
      for (const u of units.slice(0, -1)) {
        if (!this.canStart(u)) break
        prefix.push(u.key)
      }
    const key = JSON.stringify(prefix)
    this.units = units ?? []
    if (key === this.key) return
    this.key = key
    clearTimeout(this.timer)
    let common = 0
    while (common < this.ready && prefix[common] === this.stable?.[common]) common++
    this.ready = common
    if (prefix.length <= common) return
    this.timer = setTimeout(() => {
      if (this.closed || this.ended || key !== this.key) return
      if (!this.#sameFocus()) return this.reject()
      this.ready = prefix.length
      this.stable = prefix
      this.notify()
      if (!this.started) {
        this.started = true
        this.start(this.units[0].goal)
      }
    }, 140)
  }

  finish(text) {
    clearTimeout(this.timer)
    if (this.closed) return
    this.ended = true
    this.hold = false
    if (!this.started && this.lookup && splitSpeech(text)?.[0]?.key !== this.lookup.key) {
      this.lookup.controller.abort()
      this.lookup = null
    }
    if (!this.index && !this.issued && !this.#sameFocus()) {
      this.reject()
      if (!this.started) this.stop()
      return
    }
    try {
      this.finalize(text)
    } catch {
      this.reject()
      if (!this.started) this.stop()
      return
    }
    this.notify()
  }

  finalize(text) {
    if (this.closed) throw changed()
    const edit = amendSpeech(text)
    if (edit.pending) throw changed()
    if (edit.revised) {
      this.stage('revising')
      text = edit.text
    }
    const units = splitSpeech(text)
    if (!this.matches(units)) throw changed()
    if (
      units &&
      !unfinished(text) &&
      !this.config.guide &&
      units.every((u, i) =>
        u.gesture === 'other'
          ? i === units.length - 1
          : u.gesture === 'scroll'
            ? this.config.desktop && this.config.quick !== false
            : this.config.desktop || u.target,
      )
    ) {
      this.units = units
      this.ready = units.length
      this.sequence = true
    } else if (this.started) {
      if (!units || unfinished(text) || (this.config.guide && units.some((u) => u.gesture !== 'mark')))
        throw changed()
      this.units = units
      this.ready = units.length
      this.sequence = true
    } else {
      this.units = []
      this.ready = 0
      this.sequence = false
    }
    this.finalText = text
  }

  async wait(signal, dispatch = false) {
    while (!this.closed && !this.ended && (this.hold || (!dispatch && this.index >= this.ready))) {
      signal.throwIfAborted()
      this.stage('following')
      await new Promise((resolve, reject) => {
        const abort = () => {
          this.wake = null
          reject(signal.reason)
        }
        this.wake = () => {
          signal.removeEventListener('abort', abort)
          resolve()
        }
        signal.addEventListener('abort', abort, { once: true })
      })
    }
    signal.throwIfAborted()
    if (this.closed) throw changed()
    if (dispatch) return
    if (this.index === 0 && !this.#sameFocus()) throw changed()
    if (!this.ended) {
      this.planning = this.units[this.index]
      if (!this.planning || !this.#sameFocus()) throw changed()
    }
  }

  issue(unit, actions, controls) {
    if (
      this.closed ||
      this.issued ||
      this.index >= this.ready ||
      this.units[this.index]?.key !== unit.key ||
      (this.planning && this.planning.key !== unit.key)
    )
      throw changed()
    const [first, ...rest] = actions
    if (!first || first.name !== unit.gesture || rest.length > 1 || rest.some((a) => a.name !== 'done'))
      throw uncertain()
    const click = first.name === 'click'
    if (this.config.desktop && click) first.review ||= 'Voice · ' + unit.label
    this.issued = unit
    this.planning = null
    if (controls && click)
      this.expected = unit.target === 'star' ? { favorite: !controls.favorite } : { selected: unit.target }
    return [first]
  }

  acknowledge(last, controls) {
    if (!this.issued) return
    if (
      last?.name !== this.issued.gesture ||
      (this.expected && !Object.entries(this.expected).every(([k, v]) => controls?.[k] === v))
    )
      throw Error('未能确认目标变化，请检查屏幕')
    this.expected = null
    this.completed.push(this.issued)
    this.index++
    this.issued = null
  }
}
