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
  const alternate = opts.SKYDIVE_ALTERNATE_MODEL?.trim()
  const profile = (name) => ({
    model: name,
    textOnly: name === 'deepseek-v4.1-flash',
    effort: opts.SKYDIVE_EFFORT ?? (name === 'gpt-6-luna' ? 'low' : undefined),
  })
  const realtime = endpoint('https://api.openai.com', 'realtime')
  realtime.protocol = 'wss:'
  realtime.searchParams.set('model', opts.SKYDIVE_REALTIME_MODEL || 'gpt-realtime-2.1')
  return {
    responses,
    ...profile(model),
    alternate: alternate && alternate !== model ? profile(alternate) : null,
    ocrLang: opts.SKYDIVE_OCR_LANG || 'eng',
    token,
    realtime,
    realtimeKey: opts.OPENAI_API_KEY,
    voicePath: opts.SKYDIVE_ASR_DIR,
  }
}

// Both choices use the same endpoint and credential. Only a settings change
// can select another model. A failed text request must never trigger a screenshot.
export function selectModel(config, slot = 'primary') {
  if (slot === 'primary') return config
  if (slot === 'alternate' && config.alternate) return { ...config, ...config.alternate }
  throw Error('所选模型未配置，请检查设置')
}

// Explicit allowlist for renderer IPC. Do not forward a config or URL object.
export function modelMenu(config) {
  const describe = ({ model, textOnly }) => ({ model, textOnly })
  return {
    ...describe(config),
    alternate: config.alternate ? describe(config.alternate) : null,
    vision: !!config.token,
    endpoint: config.responses.origin,
  }
}
