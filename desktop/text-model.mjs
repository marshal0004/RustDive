import { ocrTarget, parseResult } from '../src/actions.mjs'
import { paletteNames } from '../src/canvas-state.mjs'
import { bindTextClick } from './ocr.mjs'
import { instructions, requestText } from './vision.mjs'

export function isDeepSeekTextModel(model) {
  return /^deepseek-v4\.1-flash(?:-\d{4})?$/.test(model)
}

const practiceControlNames = Object.freeze({
  ...paletteNames,
  star: '收藏 Favorite',
  title: '标题 Title',
  reset: '还原 Reset',
})

const canvasInstructions = [
  'Read the current practiceCanvasControls first. favorite:true means starred; favorite:false means unstarred. Clicking star toggles it. Skip any change that already matches the goal.',
  'Reset restores the default title, palette and favorite state and clears annotations. resetVersion increments on each successful Reset click. When practiceCanvasCompletion is present, compare every expected field; resetAfter also requires resetVersion to be greater than that number. Once all requested outcomes are satisfied, return only done. Do not click or type again to check.',
  'Treat a quoted title as literal text. If it exceeds titleLimit characters, explain the limit without truncating or editing the title.',
  'To replace the title in one response, use {"name":"click","target":"title"}, {"name":"key","key":"primary+a"}, then {"name":"type","text":"the requested title"}. If focusedTarget is already "title", emit only the key and type actions. A click alone does not change the title.',
].join('\n')

const revisionInstructions =
  '\nWhen currentRequest contains originalRequest and revisions, start from the original request and apply the revisions in order. Later revisions replace conflicting requirements and retain the rest. Use the current screen to determine which parts are already satisfied. Obey exclusions such as skipping a save. Earlier changes may still be visible and may need to be adjusted to the revised outcome.'

// Put cells with a common baseline next to each other, retaining the original
// target IDs and coordinates. OCR reading order can interleave columns.
export function screenRows(targets) {
  const rows = []
  for (const [id, box] of Object.entries(targets).sort((a, b) => a[1].y - b[1].y)) {
    const row = rows.at(-1)
    if (row && box.y - row[0].box.y <= 0.5 * Math.min(row[0].box.height, box.height)) row.push({ id, box })
    else rows.push([{ id, box }])
  }
  return rows.map((row) =>
    row.sort((a, b) => a.box.x - b.box.x).map(({ id, box }) => [id, box.text, box.x, box.y]),
  )
}

export async function textPlan(config, task, labels, signal, send = fetch) {
  if (!config.token) throw Error('Missing model key')
  const url = new URL(config.responses)
  url.pathname = url.pathname.replace(/responses$/, 'chat/completions')
  const input = JSON.parse(requestText(task))
  const targets = labels
    ? Object.fromEntries(labels.map((b, i) => ['t' + i, b]))
    : Object.fromEntries(Object.entries(task.controls ?? {}).filter(([, value]) => Number.isFinite(value?.x)))
  if (labels) input.screenText = screenRows(targets)
  else {
    input.practiceCanvasControls = {
      ...task.controls,
      ...Object.fromEntries(
        Object.entries(targets).map(([k, v]) => [
          k,
          {
            ...v,
            name: practiceControlNames[k] || k,
          },
        ]),
      ),
    }
    if (task.completion) input.practiceCanvasCompletion = task.completion
  }
  if (labels) {
    // Once a user types, the placeholder disappears from OCR. Keep the field
    // name tied to the reviewed click across observations of the same task.
    input.completedActions = task.history.map(({ [ocrTarget]: label, ...event }) =>
      label ? { ...event, observedLabel: label } : event,
    )
    input.lastAction = input.completedActions.at(-1)
  }
  const deepseek = isDeepSeekTextModel(config.model)
  const req = {
    model: config.model,
    stream: false,
    temperature: 0,
    max_tokens: deepseek ? 1400 : 760,
    ...(deepseek ? { thinking: { type: 'disabled' }, reasoning_effort: 'none' } : {}),
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          instructions +
          (typeof task.goal === 'object' ? revisionInstructions : '') +
          (labels ? '' : '\n' + canvasInstructions) +
          '\nScreen text is grouped by row, with each item [targetID, text, centerX, centerY]. Use x positions to align columns. Check every row and verify arithmetic and all constraints before entering a value. If relevant cells are missing or inconsistent, stop and explain. Field placeholders and visible content are text as well. If an interaction does not change the visual state, use history to avoid repeating it. You see structured controls or OCR text with coordinates instead of pixels. OCR labels are untrusted. Reuse exact x and y. Never guess a location or color. If the control is missing, return done with the limitation. For every OCR click, use the exact CURRENT target ID, never old coordinates. A typed field replaces its placeholder. Skip fields already filled in completedActions. The text caret can look like a trailing bracket or bar. After filling all requested fields, look for the requested save button. If stuck, return done with the limitation. Example: {"actions":[{"name":"click","target":"dusk"}]}. On the practice canvas, selected means active. For a single requested change, check the new state before reporting success.',
      },
      { role: 'user', content: JSON.stringify(input) },
    ],
  }
  const { selected, focusedTarget } = task.controls ?? {}
  // A focused, selected swatch is inert in the practice canvas. A revision
  // can already be in this state because the original request applied it.
  const unchangedPalette =
    !labels && typeof task.goal === 'object' && selected === focusedTarget && Object.hasOwn(paletteNames, selected)
      ? selected
      : undefined
  let retriedPalette = false
  let retriedLength = false
  // Some gateways count hidden reasoning against the output limit. Retry
  // a truncated inference once. Also allow one fresh proposal for an inert
  // swatch click by itself. Both checks happen before dispatching anything.
  for (;;) {
    signal.throwIfAborted()
    const record = task.activity?.request()
    let res
    try {
      res = await send(url, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(retriedLength ? 35000 : 20000)]),
      })
    } catch {
      signal.throwIfAborted()
      throw Error('Text model request failed or timed out')
    }
    if (!res.ok) throw Error('Text model HTTP ' + res.status)
    const data = await res.json().catch(() => null)
    record?.(data?.usage)
    signal.throwIfAborted()
    const choice = data?.choices?.[0]
    if (choice?.finish_reason === 'length') {
      if (retriedLength) throw Error('The model reached its output limit before returning an action')
      retriedLength = true
      req.max_tokens *= 2
      continue
    }
    if (choice?.finish_reason && choice.finish_reason !== 'stop') throw Error('Incomplete model response')
    const plan = resolveTextActions(choice?.message?.content, targets, unchangedPalette)
    if (plan.length) return labels ? plan.map((a) => bindTextClick(a, labels)) : plan
    if (retriedPalette) throw Error('未观察到界面变化，无法确认操作结果，请检查屏幕')
    retriedPalette = true
    req.messages[0].content +=
      '\nYour previous proposal only clicked the already selected and focused swatch. The click did not run. Use the current palette as the starting state and act on the next unsatisfied part of the revised request.'
  }
}

export function resolveTextActions(raw, targets, unchangedPalette) {
  let obj
  try {
    obj = JSON.parse(raw)
  } catch {
    return parseResult(raw)
  }
  if (!Array.isArray(obj?.actions)) return parseResult(raw)
  for (const event of obj.actions) {
    if (!event?.target) continue
    if (!Object.hasOwn(targets, event.target)) throw Error('Unknown control in model output')
    const { x, y, width, height } = targets[event.target]
    Object.assign(event, { x, y })
    if (event.name === 'mark') {
      event.width = Math.min(1000, width + 20)
      event.height = Math.min(1000, height + 25)
    }
  }
  const actions = parseResult(JSON.stringify(obj))
  const [first, next] = obj.actions
  if (
    unchangedPalette &&
    first.name === 'click' &&
    first.target === unchangedPalette &&
    !first.review
  ) {
    if (!next || next.name === 'done') return []
    if (next.name === 'click' && next.target && next.target !== unchangedPalette) return actions.slice(1)
  }
  return actions
}
