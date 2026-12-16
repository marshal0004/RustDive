import { action, visibleOnly } from '../src/actions.mjs'

// A round has exactly one owner, even if the goal checker replaces the
// plan. A complete object can start read-only work, never drive the OS.
// Keep the final batch, approval and observation barriers in Session.
export async function withActionFeedback(plan, execute, signal, { current, paint, timing }) {
  let slot
  function retire() {
    const old = slot
    slot = null
    if (!old) return
    old.controller.abort()
    if (old.visible) paint({ name: 'clearPreview' })
  }
  const run = (task, frame, request) => {
    request.throwIfAborted()
    signal.throwIfAborted()
    retire()
    const round = (slot = { task, controller: new AbortController(), start: performance.now() })
    const onStreamAction = (candidate, index) => {
      if (slot !== round || signal.aborted || request.aborted || !current()) return
      if (index === 0) timing?.('firstStreamAction', round.start)
      if (['mark', 'arrow', 'draw'].includes(candidate.name)) {
        round.visible = true
        // Unverified model text must never appear as an instruction.
        paint({ ...candidate, label: '', preview: true })
        return
      }
      if (index || round.click || candidate.name !== 'click' || task.config.guide) return
      try {
        task.assertNextStep?.(candidate)
      } catch {
        return
      }
      round.click = candidate
      round.visible = true
      paint({
        name: 'mark',
        x: candidate.x,
        y: candidate.y,
        shape: 'circle',
        width: 42,
        height: 60,
        color: 'blue',
        label: '正在核对目标…',
        preview: true,
      })
      if (task.streamReviewer) {
        const check = AbortSignal.any([signal, round.controller.signal])
        round.checked = Promise.resolve(task.streamReviewer(candidate, check)).then(
          () => null,
          (error) => error || Error('视觉核验未完成，已取消点击'),
        )
      }
    }
    return plan({ ...task, onStreamAction }, frame, request)
  }
  signal.addEventListener('abort', retire, { once: true })
  try {
    const actions = await execute(run)
    signal.throwIfAborted()
    const first = actions[0]
    const round = slot
    if (round?.checked && current() && sameClick(first, round.click)) {
      // A successful plan's own request may have closed. The check is
      // scoped to the live Session, and can only validate this exact click.
      const check = async (click, active) => {
        active.throwIfAborted()
        if (!sameClick(click, round.click)) throw Error('点击目标已变化')
        const error = await round.checked
        active.throwIfAborted()
        if (error) throw error
      }
      check.preparedRisk = round.task.streamReviewer.preparedRisk
      round.task.setReviewer(check)
      slot = null
      paint({ name: 'clearPreview' })
    }
    return actions
  } finally {
    signal.removeEventListener('abort', retire)
    retire()
  }
}

function sameClick(a, b) {
  return a?.name === 'click' && a.x === b.x && a.y === b.y
}

function invalid() {
  throw Error('DeepSeek 流式响应无效')
}

// Scan the canonical {"actions":[...]} envelope once. Only a closed object
// is a preview candidate. parseResult still validates the entire final plan.
function candidates(signal, notify) {
  let text = '',
    start = 0,
    end = 0,
    depth = 0,
    count = 0
  let quoted = false,
    escaped = false,
    finished = false
  const inputs = new Set()
  return {
    append(delta) {
      const previous = text.length
      if (previous + delta.length > 65536) invalid()
      text += delta
      for (let i = previous; i < text.length; i++) {
        const c = text[i]
        if (quoted) {
          if (escaped) escaped = false
          else if (c === '\\') escaped = true
          else if (c === '"') quoted = false
          continue
        }
        if (c === '"') quoted = true
        if (c === '{') {
          depth++
          if (depth !== 2) continue
          const before = count ? /^\s*,\s*$/ : /^\s*\{\s*"actions"\s*:\s*\[\s*$/
          if (finished || count >= 8 || !before.test(text.slice(end, i))) invalid()
          start = i
        }
        if (c !== '}') continue
        depth--
        if (depth !== 1) continue
        end = i + 1
        const candidate = action(JSON.parse(text.slice(start, end)))
        if (!visibleOnly.has(candidate.name)) {
          // Without transport sequence numbers a repeated input is ambiguous.
          // Never merge arbitrary equal text deltas (e.g. digits in a label).
          const { review, expectedEffect, ...input } = candidate
          const key = JSON.stringify(input)
          if (inputs.has(key)) invalid()
          inputs.add(key)
        }
        finished = candidate.name === 'done'
        signal.throwIfAborted()
        notify(candidate, count++)
        signal.throwIfAborted()
      }
    },
    complete() {
      if (!count || !/^\s*\]\s*\}\s*$/.test(text.slice(end))) invalid()
      return text
    },
  }
}

function completion(signal, notify) {
  const plan = candidates(signal, notify)
  const delivered = new Map()
  let previous, streamId, finish, usage
  return (payload, id) => {
    signal.throwIfAborted()
    if (id) {
      // SSE event IDs, when supplied, identify chunks. The completion ID in
      // the JSON body identifies the whole request and normally repeats.
      if (delivered.has(id)) {
        if (delivered.get(id) !== payload) invalid()
        return
      }
      if (/^\d+$/.test(id)) {
        const n = Number(id)
        if (!Number.isSafeInteger(n) || (previous != null && n !== previous + 1)) invalid()
        previous = n
      }
      delivered.set(id, payload)
    }
    if (payload === '[DONE]') {
      if (finish !== 'stop') invalid()
      return { choices: [{ finish_reason: finish, message: { content: plan.complete() } }], usage }
    }
    const event = JSON.parse(payload)
    if (event.error || !Array.isArray(event.choices)) invalid()
    if (event.id != null) {
      streamId ??= event.id
      if (event.id !== streamId) invalid()
    }
    if (event.usage) usage = event.usage
    if (finish && !event.choices.length && event.usage) return
    if (finish || event.choices.length !== 1) invalid()
    const { delta, finish_reason, index = 0 } = event.choices[0]
    if (index !== 0 || delta?.tool_calls || delta?.function_call) invalid()
    if (finish_reason != null && finish_reason !== 'stop') invalid()
    finish = finish_reason
    if (delta?.content != null) {
      if (typeof delta.content !== 'string') invalid()
      plan.append(delta.content)
    }
  }
}

// DeepSeek sends data-only SSE with a terminal [DONE]. A server ignoring
// stream:true can still return an ordinary JSON completion. Bound both paths.
export async function readCompletion(response, signal, notify) {
  const sse = /^text\/event-stream\b/i.test(response.headers.get('content-type') ?? '')
  const consume = sse && notify && completion(signal, notify)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const reader = response.body.getReader()
  const cancel = () => reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    if (sse && !consume) invalid()
    let bytes = 0,
      pending = '',
      id,
      data = []
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      if (done) {
        if (consume) invalid()
        return JSON.parse(pending + decoder.decode())
      }
      bytes += value.byteLength
      if (bytes > (sse ? 2 * 1024 * 1024 : 256 * 1024)) invalid()
      const chunk = decoder.decode(value, { stream: true })
      if (!consume || !chunk.includes('\n')) {
        pending += chunk
        continue
      }
      const lines = (pending + chunk).split(/\r?\n/)
      pending = lines.pop()
      for (const line of lines) {
        if (!line) {
          const result = data.length && consume(data.join('\n'), id)
          if (result) return result
          data = []
          id = undefined
        } else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
        else if (line.startsWith('id:')) id = line.slice(3).trim()
        else if (line.startsWith('event:') && line.slice(6).trim() === 'error') invalid()
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}
