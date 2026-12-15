import { parseResult } from '../src/actions.mjs'
import { instructions, requestText } from './vision.mjs'

// Explicit native screenshot mode. Never route frames through the OCR proxy or reuse its credential.
export async function planDeepSeek(config, task, image, signal, send = fetch) {
  signal.throwIfAborted()
  const key = config.deepseekKey?.trim()
  if (!key) throw Error('未配置 DeepSeek 视觉模型密钥')
  if (typeof image !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)) {
    throw Error('DeepSeek 截图无效')
  }
  const body = {
    model: 'deepseek-flash',
    thinking: { type: 'disabled' },
    temperature: 0,
    max_tokens: 1400,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: instructions },
      {
        role: 'user',
        content: [
          { type: 'text', text: requestText(task) },
          { type: 'image_url', image_url: { url: image, detail: 'original' } },
        ],
      },
    ],
  }
  const record = task.activity?.request()
  let res, data
  try {
    res = await send('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
    })
    if (res.ok) data = await res.json()
  } catch (e) {
    signal.throwIfAborted()
    throw Error(e.name === 'TimeoutError' ? 'DeepSeek 45 秒内没有响应' : 'DeepSeek 连接失败或响应无效')
  }
  signal.throwIfAborted()
  if (!res.ok) throw Error('DeepSeek 请求失败 (HTTP ' + res.status + ')，请检查密钥、权限和额度')
  record?.(data?.usage)
  const choice = data?.choices?.[0]
  const text = choice?.message?.content
  if (choice?.finish_reason !== 'stop' || typeof text !== 'string' || !text.trim()) {
    throw Error('DeepSeek 没有完成响应，已停止')
  }
  return parseResult(text)
}
