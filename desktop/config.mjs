import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'

function endpoint(base, suffix) {
  const url = new URL(base)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw Error('模型地址必须为 HTTP(S) 基础地址')
  }
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1/' + suffix
  return url
}

export function loadConfig(file, env = process.env) {
  let dot = {}
  try {
    dot = parseEnv(readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const opts = { ...dot, ...env }
  // Keep the two providers' credentials isolated, even if both are configured.
  const proxy = Boolean(opts.BASE_URL)
  const responses = endpoint(opts.BASE_URL || opts.OPENAI_BASE_URL || 'https://api.openai.com', 'responses')
  const token = proxy ? opts.AUTH_TOKEN : opts.OPENAI_API_KEY
  const model = opts.SKYDIVE_MODEL || (proxy ? 'deepseek-v4.1-flash' : 'gpt-5-mini')
  const realtime = endpoint('https://api.openai.com', 'realtime')
  realtime.protocol = 'wss:'
  realtime.searchParams.set('model', opts.SKYDIVE_REALTIME_MODEL || 'gpt-realtime-2.1')
  return {
    responses,
    model,
    textOnly: model === 'deepseek-v4.1-flash',
    ocrLang: opts.SKYDIVE_OCR_LANG || 'eng',
    effort: opts.SKYDIVE_EFFORT ?? (model === 'gpt-6-luna' ? 'low' : undefined),
    token,
    realtime,
    realtimeKey: opts.OPENAI_API_KEY,
    voicePath: opts.SKYDIVE_ASR_DIR,
  }
}
