import { loadConfig } from '../desktop/config.mjs'

// The same recording and profile must exercise the same execution policy on
// the practice canvas and the disposable desktop. Text is a legacy control.
export const voiceOptions = {
  route: { type: 'string' },
  brain: { type: 'string' },
  baseline: { type: 'boolean' },
  'plan-only': { type: 'boolean' },
  continuous: { type: 'boolean' },
  env: { type: 'string' },
  audio: { type: 'string' },
  sequence: { type: 'string' },
  help: { type: 'boolean' },
}

export function voiceProfile(options) {
  const { env, route = env ? 'vision' : 'text', brain = 'single', baseline = false } = options
  const planOnly = options['plan-only'] === true
  if (
    !['text', 'vision'].includes(route) ||
    !['single', 'dual'].includes(brain) ||
    (route === 'text' && (brain !== 'single' || options.continuous)) ||
    (route === 'vision' && !env) ||
    (baseline && planOnly) ||
    (options.continuous && (baseline || planOnly))
  )
    throw Error('Invalid trial options')
  return { route, brain, baseline, continuous: route === 'vision' && !baseline && !planOnly }
}

export function voiceEnvironment(path, route) {
  // Electron may load .env independently. Keep only the explicitly selected
  // credentials, even when the checkout contains several different profiles.
  const env = {
    SKYDIVE_TIMINGS: '1',
    VALEN_DISABLED: '1',
    SKYDIVE_ALTERNATE_MODEL: '',
    SKYDIVE_MODEL: 'deepseek-v4.1-flash',
    BASE_URL: '',
    AUTH_TOKEN: '',
    OPENAI_API_KEY: '',
    DEEPSEEK_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    CHAT_BASE_URL: '',
    CHAT_API_KEY: '',
    OPENROUTER_API_KEY: '',
    TYPESAFE_API_KEY: '',
  }
  for (const key of [
    'PATH',
    'HOME',
    'USER',
    'LANG',
    'LC_ALL',
    'TMPDIR',
    'DISPLAY',
    'XAUTHORITY',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'LD_LIBRARY_PATH',
    'SKYDIVE_ASR_DIR',
    'SystemRoot',
    'TEMP',
    'USERPROFILE',
  ])
    if (process.env[key]) env[key] = process.env[key]
  if (!path) return env
  const config = loadConfig(path, {})
  if (config.voicePath) env.SKYDIVE_ASR_DIR = config.voicePath
  if (route === 'vision') {
    if (!config.deepseekKey) throw Error('Missing DeepSeek vision key')
    env.DEEPSEEK_API_KEY = config.deepseekKey
  } else {
    const model = config.textOnly ? config : config.alternate
    if (!config.token || !model?.textOnly) throw Error('Missing DeepSeek text profile')
    env.BASE_URL = config.responses.href
    env.AUTH_TOKEN = config.token
    env.SKYDIVE_MODEL = model.model
  }
  return env
}
