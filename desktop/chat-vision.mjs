import { readCompletion, rejectsStream } from './action-stream.mjs'
import { parseResult, visibleOnly } from '../src/actions.mjs'
import { instructions, requestText } from './vision.mjs'

export function isLoopbackUrl(value) {
  try {
    const u = value instanceof URL ? value : new URL(String(value))
    if (!['http:', 'https:'].includes(u.protocol)) return false
    return ['localhost', '[::1]'].includes(u.hostname) || /^127(?:\.\d{1,3}){3}$/.test(u.hostname)
  } catch {
    return false
  }
}

// Generic OpenAI-compatible Chat Completions vision planner (Ollama, LM Studio,
// OpenRouter, Qwen-VL, etc.). Empty API keys are permitted on loopback hosts only.
export async function planChatVision(provider, task, image, signal, send = fetch) {
  signal?.throwIfAborted()
  if (!provider?.chatUrl) throw Error('未配置兼容视觉模型地址')
  const url = provider.chatUrl instanceof URL ? provider.chatUrl : new URL(String(provider.chatUrl))
  if (!['http:', 'https:'].includes(url.protocol)) throw Error('未配置兼容视觉模型地址')
  const key = provider.chatKey?.trim() || ''
  if (!key && !isLoopbackUrl(url)) throw Error('远程视觉模型需要 API 密钥')
  if (typeof image !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)) {
    throw Error('视觉模型截图无效')
  }
  const headers = { 'Content-Type': 'application/json' }
  if (key) headers.Authorization = 'Bearer ' + key
  const body = {
    model: provider.model,
    temperature: 0,
    max_tokens: 1400,
    messages: [
      { role: 'system', content: instructions },
      {
        role: 'user',
        content: [
          { type: 'text', text: requestText(task) },
          { type: 'image_url', image_url: { url: image } },
        ],
      },
    ],
  }
  const streaming =
    task.config.speed === 'fast' &&
    typeof task.onStreamAction === 'function' &&
    !task.unit &&
    !task.reviewing &&
    !task.landmarks
  const timeout = AbortSignal.timeout(45000)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  let res, data, record
  const request = (stream) => {
    combined.throwIfAborted()
    record = task.activity?.request?.()
    return send(url.toString(), {
      method: 'POST',
      headers,
      body: JSON.stringify(stream ? { ...body, stream: true } : body),
      redirect: 'error',
      signal: combined,
    })
  }
  try {
    res = await request(streaming)
    if (streaming && !res.ok && (await rejectsStream(res, combined))) {
      record?.()
      res = await request(false)
    }
    if (res.ok) {
      data = streaming
        ? await readCompletion(res, combined, (candidate, index) => {
            if (task.config.guide && !visibleOnly.has(candidate.name)) throw Error('仅标注模式下不能操作界面')
            task.onStreamAction(candidate, index)
          })
        : await res.json()
    } else res.body?.cancel().catch(() => {})
  } catch (e) {
    signal?.throwIfAborted()
    throw Error(e.name === 'TimeoutError' ? '模型 45 秒内没有响应' : '模型连接失败，请检查网络和基础地址')
  }
  signal?.throwIfAborted()
  if (!res.ok) throw Error('模型请求失败 (HTTP ' + res.status + ')，请检查模型名称、权限和额度')
  record?.(data?.usage)
  const choice = data?.choices?.[0]
  if (choice?.finish_reason && !['stop', 'end_turn'].includes(choice.finish_reason)) {
    throw Error('模型没有完成响应')
  }
  const content = choice?.message?.content
  const text = Array.isArray(content)
    ? content
        .filter((c) => c?.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text)
        .join('')
    : content
  if (typeof text !== 'string' || !text.trim()) throw Error('模型没有完成响应')
  return parseResult(text)
}
