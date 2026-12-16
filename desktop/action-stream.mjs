import { parseResult } from '../src/actions.mjs'

export const isActionStream = (response) =>
  /^text\/event-stream\b/i.test(response.headers.get('content-type') ?? '')

const incomplete = () => Error('模型没有完成流式响应，已停止')
const inputs = new Set(['click', 'doubleClick', 'rightClick', 'drag', 'scroll', 'key', 'type'])

// An early proposal must contain the whole interaction, including a possible
// select-all and type. Completion and annotation still require a finished reply.
function readyProposal(text, controls) {
  if (!text.trimEnd().endsWith('}')) return
  try {
    const actions = parseResult(text, controls)
    if (actions.length === 1 && inputs.has(actions[0].name)) return actions
    const names = actions.map((a) => a.name).join(',')
    if (names === 'click,type' ||
        (['click,key,type', 'key,type'].includes(names) && actions.at(-2).key === 'primary+a'))
      return actions
  } catch {
    // A closing brace can belong to an action inside an unfinished array.
  }
}

function packet(data, protocol) {
  if (data === '[DONE]') return { end: true }
  const event = JSON.parse(data)
  if (!event || event.error) throw incomplete()
  if (protocol === 'chat') {
    const choice = event.choices?.[0]
    if (choice?.delta?.refusal || (choice?.finish_reason && !['stop', 'end_turn'].includes(choice.finish_reason)))
      throw incomplete()
    return { delta: choice?.delta?.content, finished: !!choice?.finish_reason, usage: event.usage }
  }
  if (protocol === 'responses') {
    if (['error', 'response.failed', 'response.incomplete', 'response.refusal.delta'].includes(event.type))
      throw incomplete()
    if (event.type === 'response.output_text.delta') return { delta: event.delta }
    if (event.type === 'response.completed') return { finished: true, end: true, usage: event.response?.usage }
    return {}
  }
  if (event.type === 'error') throw incomplete()
  if (event.type === 'content_block_delta') return { delta: event.delta?.text }
  if (event.type === 'message_start') return { usage: event.message?.usage }
  if (event.type === 'message_delta') {
    const stop = event.delta?.stop_reason
    if (stop && !['end_turn', 'stop_sequence'].includes(stop)) throw incomplete()
    return { finished: !!stop, usage: event.usage }
  }
  return { end: event.type === 'message_stop' }
}

export async function readActionStream(response, protocol, signal, controls) {
  const reader = response.body?.getReader()
  if (!reader) throw incomplete()
  const cancel = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  const decode = new TextDecoder()
  let buffer = '', data = '', text = '', finished = false, usage
  try {
    for (;;) {
      signal.throwIfAborted()
      const chunk = await reader.read()
      signal.throwIfAborted()
      buffer += decode.decode(chunk.value, { stream: !chunk.done })
      // A CR at the end of a chunk may be the first half of a CRLF.
      const lines = chunk.done ? /\r\n|\n|\r/g : /\r\n|\n|\r(?!$)/g
      let lineEnd, offset = 0
      while ((lineEnd = lines.exec(buffer))) {
        const line = buffer.slice(offset, lineEnd.index)
        offset = lines.lastIndex
        if (line.startsWith('data:')) data += line.slice(5).replace(/^ /, '') + '\n'
        if (data.length > 1024 * 1024) throw incomplete()
        if (line || !data) continue
        const update = packet(data.slice(0, -1), protocol)
        data = ''
        if (typeof update.delta === 'string') text += update.delta
        if (text.length > 64 * 1024) throw incomplete()
        if (update.usage) usage = { ...usage, ...update.usage }
        if (update.finished) finished = true
        if (update.end) {
          if (!finished) throw incomplete()
          return { actions: parseResult(text, controls), usage }
        }
        const actions = readyProposal(text, controls)
        if (actions) return { actions, usage }
      }
      buffer = buffer.slice(offset)
      if (buffer.length > 1024 * 1024) throw incomplete()
      if (chunk.done) {
        if (!finished || data || buffer.trim()) throw incomplete()
        return { actions: parseResult(text, controls), usage }
      }
    }
  } catch {
    signal.throwIfAborted()
    throw incomplete()
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}
