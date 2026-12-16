import { parseResult } from '../src/actions.mjs'
import { instructions, requestText, reviewerInstructions } from './vision.mjs'
import { isActionStream, readActionStream } from './action-stream.mjs'

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'
export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-4-5'

function splitImage(image) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(String(image || ''))
  if (!m) throw Error('Anthropic 截图无效')
  return { media_type: m[1], data: m[2] }
}

// Native Anthropic Messages API vision planner.
export async function planAnthropic(provider, task, image, signal, send = fetch) {
  signal?.throwIfAborted()
  const key = provider?.anthropicKey?.trim()
  if (!key) throw Error('未配置 Anthropic API 密钥')
  const { media_type, data: imgData } = splitImage(image)
  const body = {
    model: provider.model || DEFAULT_ANTHROPIC_MODEL,
    max_tokens: 1400,
    temperature: 0,
    ...(task.streamActions && { stream: true }),
    system: task.reviewing ? reviewerInstructions : instructions,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: requestText(task) },
          { type: 'image', source: { type: 'base64', media_type, data: imgData } },
        ],
      },
    ],
  }
  const record = task?.activity?.request?.()
  const timeout = AbortSignal.timeout(45000)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  let res, data
  try {
    res = await send(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: combined,
    })
    if (res.ok && !(task.streamActions && isActionStream(res))) data = await res.json()
  } catch (e) {
    signal?.throwIfAborted()
    throw Error(e.name === 'TimeoutError' ? 'Anthropic 45 秒内没有响应' : 'Anthropic 连接失败或响应无效')
  }
  signal?.throwIfAborted()
  if (!res.ok) throw Error('Anthropic 请求失败 (HTTP ' + res.status + ')，请检查密钥、权限和额度')
  if (task.streamActions && isActionStream(res)) {
    const result = await readActionStream(res, 'anthropic', combined, task.controls)
    record?.(result.usage)
    return result.actions
  }
  record?.(data?.usage)
  if (data?.stop_reason && !['end_turn', 'stop_sequence'].includes(data.stop_reason)) {
    throw Error('Anthropic 没有完成响应，已停止')
  }
  const text = Array.isArray(data?.content)
    ? data.content
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('')
    : ''
  if (!text.trim()) throw Error('Anthropic 没有完成响应，已停止')
  return parseResult(text, task.controls)
}
