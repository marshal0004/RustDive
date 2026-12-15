import { draftConfig } from './setup.mjs'
import { GeminiLive } from './gemini-live.mjs'
import { selectModel } from './config.mjs'

// Only constant result codes may cross IPC. Never echo a server body, URL or network error.
function failure(status) {
  if (status === 401 || status === 403) return 'access'
  if (status === 402 || status === 429) return 'quota'
  if (status >= 500) return 'service'
  return 'model'
}

async function checkLive(config, signal, Socket) {
  let live
  try {
    return await new Promise((resolve) => {
      signal.addEventListener('abort', () => resolve('timeout'), { once: true })
      live = new GeminiLive(
        config,
        {
          ready: () => resolve('live'),
          error: () => resolve('liveError'),
        },
        Socket,
      )
    })
  } finally {
    live?.close()
  }
}

async function checkText(config, signal, send) {
  const deepseek = !!config.deepseekKey
  const { model, textOnly } = deepseek ? selectModel(config, 'deepseek') : config
  const chat = deepseek || textOnly
  const endpoint = deepseek ? new URL('https://api.deepseek.com/chat/completions') : new URL(config.responses)
  if (textOnly) endpoint.pathname = endpoint.pathname.replace(/responses$/, 'chat/completions')
  const prompt = 'Reply with OK.'
  const body = chat
    ? {
        model,
        messages: [{ role: 'user', content: prompt }],
        thinking: { type: 'disabled' },
        max_tokens: 16,
      }
    : { model, input: prompt, max_output_tokens: 128, store: false }
  const res = await send(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (config.deepseekKey || config.token),
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal,
  })
  if (!res.ok) {
    await res.body?.cancel()
    return failure(res.status)
  }
  // A custom endpoint may serve a login page or an unbounded stream.
  if (!res.body) return 'invalid'
  let size = 0
  const chunks = []
  for await (const chunk of res.body) {
    size += chunk.byteLength
    if (size > 65536) return 'invalid'
    chunks.push(chunk)
  }
  let result
  try {
    result = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    return 'invalid'
  }
  const nonempty = (value) => typeof value === 'string' && value.trim().length > 0
  const choice = result?.choices?.[0]
  const completed = chat
    ? choice?.finish_reason === 'stop' && nonempty(choice.message?.content)
    : result?.status === 'completed' &&
      Array.isArray(result.output) &&
      result.output.some(
        (item) =>
          item?.type === 'message' &&
          Array.isArray(item.content) &&
          item.content.some((part) => part?.type === 'output_text' && nonempty(part.text)),
      )
  return completed ? 'text' : 'invalid'
}

// Validate the draft without accessing a saved connection, desktop, history, or microphone.
export async function probeConnection(input, { send = fetch, Socket, timeout = 12000 } = {}) {
  const config = draftConfig(input)
  const controller = new AbortController()
  const { signal } = controller
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    return await (config.geminiKey ? checkLive(config, signal, Socket) : checkText(config, signal, send))
  } catch {
    if (signal.aborted) return 'timeout'
    return config.geminiKey ? 'liveError' : 'network'
  } finally {
    clearTimeout(timer)
  }
}
