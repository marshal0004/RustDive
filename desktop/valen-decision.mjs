export const DEFAULT_VALEN_URL = 'https://api.valen-team.workers.dev'
export const DEFAULT_VALEN_MODEL = 'valen-2b'

export function decisionsUrl(base = DEFAULT_VALEN_URL) {
  const url = new URL(base)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw Error('VALEN_API_URL must be a plain HTTP(S) base URL')
  }
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1(?:\/decisions)?$/, '') + '/v1/decisions'
  return url.toString()
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n))
}

export async function askValen({
  image,
  text,
  questions,
  model = process.env.VALEN_MODEL || DEFAULT_VALEN_MODEL,
  baseUrl = process.env.VALEN_API_URL || DEFAULT_VALEN_URL,
  apiKey = process.env.VALEN_API_KEY,
  temperature,
  signal,
  fetcher = fetch,
}) {
  if (!Array.isArray(questions) || !questions.length || questions.length > 8) {
    throw Error('Valen-Decision requires 1 to 8 questions per request')
  }
  if (!image && !text) throw Error('Valen-Decision requires an image or text input')

  const content = []
  if (text) content.push({ type: 'input_text', text: String(text) })
  if (image) content.push({ type: 'input_image', image_url: image })
  const input = image ? [{ role: 'user', content }] : String(text)

  const headers = { 'content-type': 'application/json' }
  if (apiKey?.trim()) headers.authorization = `Bearer ${apiKey.trim()}`

  const body = { model, input, questions }
  if (Number.isFinite(temperature) && temperature > 0) body.temperature = temperature

  const timeout = AbortSignal.timeout(30000)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout

  const res = await fetcher(decisionsUrl(baseUrl), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: combined,
  })
  if (!res.ok) throw Error(`Valen-Decision API returned HTTP ${res.status}`)
  const data = await res.json()
  if (!Array.isArray(data?.answers)) throw Error('Valen-Decision API returned an invalid response')
  return { model: data.model || model, answers: data.answers }
}

export async function locateWithValen({ image, target, ...opts }) {
  if (!image) throw Error('An image is required to locate a UI target')
  const instructions = String(target || '').trim()
  if (!instructions) throw Error('target description must be non-empty')

  const { model, answers } = await askValen({
    ...opts,
    image,
    questions: [{ name: 'target', type: 'bbox', instructions, image: 0 }],
  })
  const ans = answers.find((a) => a?.type === 'bbox')
  if (
    !ans ||
    !Array.isArray(ans.bbox) ||
    ans.bbox.length !== 4 ||
    !ans.bbox.every(Number.isFinite) ||
    !Array.isArray(ans.point) ||
    ans.point.length !== 2 ||
    !ans.point.every(Number.isFinite)
  ) {
    throw Error('Valen-Decision did not return a bounding box')
  }
  const [x1, y1, x2, y2] = ans.bbox
  const [px, py] = ans.point
  return {
    model,
    x: clamp(Math.round(px * 1000), 0, 1000),
    y: clamp(Math.round(py * 1000), 0, 1000),
    width: clamp(Math.round((x2 - x1) * 1000), 4, 1000),
    height: clamp(Math.round((y2 - y1) * 1000), 4, 1000),
    bbox: ans.bbox,
    point: ans.point,
    confidence: ans.confidence,
  }
}
