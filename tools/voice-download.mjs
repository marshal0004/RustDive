// GitHub is not reachable from every network. Probe direct access and a small
// set of HTTPS mirrors together, then use the best route. Mirrors never replace
// the caller's pinned SHA-256 check.
import { open, rm } from 'node:fs/promises'

const PROBE_BYTES = 512 * 1024
const PROBE_TIMEOUT_MS = 5000
const MIN_DIRECT_BYTES_PER_SECOND = 1024 * 1024
const IDLE_TIMEOUT_MS = 30000
const USER_AGENT = 'open-skydive-voice-install'

export const MIRROR_PREFIXES = [
  'https://gh-proxy.org/',
  'https://gh-proxy.com/',
  'https://hk.gh-proxy.com/',
  'https://ghfast.top/',
  'https://ghproxy.net/',
]

export function voiceArchiveUrl(modelName) {
  return `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${modelName}.tar.bz2`
}

function https(value) {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

export function voiceSources(url, env = process.env) {
  const custom = typeof env?.SKYDIVE_VOICE_URL === 'string' ? env.SKYDIVE_VOICE_URL.trim() : ''
  if (custom) {
    if (!https(custom)) throw Error('SKYDIVE_VOICE_URL 必须是 HTTPS 地址')
    return [{ id: 'custom', label: new URL(custom).host, url: custom }]
  }
  const configured = String(env?.SKYDIVE_GITHUB_MIRRORS ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const prefixes = configured.length ? configured : MIRROR_PREFIXES
  const sources = [{ id: 'direct', label: 'GitHub', url }]
  const seen = new Set([url])
  for (const prefix of prefixes) {
    let base
    try {
      base = new URL(prefix.endsWith('/') ? prefix : prefix + '/')
    } catch {
      continue
    }
    if (base.protocol !== 'https:') continue
    const mirrorUrl = base.href + url
    if (seen.has(mirrorUrl)) continue
    seen.add(mirrorUrl)
    sources.push({ id: base.host, label: base.host, url: mirrorUrl })
  }
  return sources
}

function responseSize(headers) {
  const total = headers?.get?.('content-range')?.match(/\/(\d+)\s*$/)?.[1]
  if (total) return Number(total)
  const length = headers?.get?.('content-length')
  return /^\d+$/.test(length ?? '') ? Number(length) : undefined
}

export async function probeSource(
  source,
  { fetchImpl = fetch, timeoutMs = PROBE_TIMEOUT_MS, sampleBytes = PROBE_BYTES } = {},
) {
  const started = Date.now()
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  try {
    const response = await fetchImpl(source.url, {
      headers: { range: `bytes=0-${sampleBytes - 1}`, 'accept-encoding': 'identity', 'user-agent': USER_AGENT },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (!response?.ok) throw Error(`HTTP ${response?.status ?? '无响应'}`)
    const total = responseSize(response.headers)
    const reader = response.body?.getReader?.()
    if (!reader) throw Error('响应没有内容')
    let bytes = 0
    try {
      while (bytes < sampleBytes) {
        const { value, done } = await reader.read()
        if (done) break
        if (value?.byteLength) bytes += Math.min(value.byteLength, sampleBytes - bytes)
      }
    } catch (error) {
      if (!timedOut || bytes === 0) throw error
    } finally {
      try {
        await reader.cancel?.()
      } catch {}
      try {
        reader.releaseLock?.()
      } catch {}
    }
    if (!bytes) throw Error('探测响应为空')
    const elapsedMs = Math.max(1, Date.now() - started)
    return { ...source, ok: true, total, bytes, elapsedMs, bytesPerSecond: bytes / (elapsedMs / 1000) }
  } catch (error) {
    if (timedOut) throw Error('连接超时')
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function rankSources(probes, { minDirectBytesPerSecond = MIN_DIRECT_BYTES_PER_SECOND } = {}) {
  const usable = (probes ?? []).filter((probe) => probe?.ok && probe.bytes > 0)
  const rate = (probe) => (Number.isFinite(probe.bytesPerSecond) ? probe.bytesPerSecond : 0)
  const direct = usable.find((probe) => probe.id === 'direct')
  const mirrors = usable.filter((probe) => probe.id !== 'direct').sort((a, b) => rate(b) - rate(a))
  if (direct && rate(direct) >= minDirectBytesPerSecond) return [direct, ...mirrors]
  return direct ? [...mirrors, direct] : mirrors
}

export async function resolveVoiceSources(url, options = {}) {
  const {
    env = process.env,
    fetchImpl = fetch,
    timeoutMs = PROBE_TIMEOUT_MS,
    sampleBytes = PROBE_BYTES,
    minDirectBytesPerSecond = MIN_DIRECT_BYTES_PER_SECOND,
  } = options
  const sources = voiceSources(url, env)
  const probes = await Promise.all(
    sources.map(async (source) => {
      try {
        return await probeSource(source, { fetchImpl, timeoutMs, sampleBytes })
      } catch (error) {
        return { ...source, ok: false, error }
      }
    }),
  )
  return { probes, ranked: rankSources(probes, { minDirectBytesPerSecond }) }
}

async function downloadFile(url, file, { fetchImpl = fetch, log = () => {}, onProgress, idleTimeoutMs = IDLE_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  let stalled = false
  let timer
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      stalled = true
      controller.abort()
    }, idleTimeoutMs)
  }
  let reader, handle
  let received = 0
  arm()
  try {
    const response = await fetchImpl(url, {
      headers: { 'accept-encoding': 'identity', 'user-agent': USER_AGENT },
      redirect: 'follow',
      signal: controller.signal,
    })
    if (!response?.ok) throw Error(`HTTP ${response?.status ?? '无响应'}`)
    const total = responseSize(response.headers)
    reader = response.body?.getReader?.()
    if (!reader) throw Error('响应没有内容')
    handle = await open(file, 'w')
    let loggedAt = Date.now()
    for (;;) {
      arm()
      const { value, done } = await reader.read()
      arm()
      if (done) break
      if (!value?.byteLength) continue
      if (total != null && received + value.byteLength > total) throw Error('响应大小超过预期')
      let offset = 0
      while (offset < value.byteLength) {
        const { bytesWritten } = await handle.write(value, offset, value.byteLength - offset)
        if (!bytesWritten) throw Error('写入失败')
        offset += bytesWritten
      }
      received += value.byteLength
      onProgress?.(received, total)
      const now = Date.now()
      if (now - loggedAt >= 2000) {
        loggedAt = now
        const amount = (received / 1048576).toFixed(1)
        const percent = total ? ` ${Math.floor((received / total) * 100)}%` : ''
        log(`已下载 ${amount} MB${percent}`)
      }
    }
    if (total != null && received !== total) throw Error(`下载不完整（${received}/${total}）`)
    return received
  } catch (error) {
    if (stalled) throw Error('下载超时')
    throw error
  } finally {
    clearTimeout(timer)
    try {
      await reader?.cancel?.()
    } catch {}
    try {
      reader?.releaseLock?.()
    } catch {}
    try {
      await handle?.close()
    } catch {}
  }
}

export async function downloadVoiceArchive({
  url,
  file,
  env = process.env,
  fetchImpl = fetch,
  log = console.log,
  onProgress,
  idleTimeoutMs = IDLE_TIMEOUT_MS,
  probeTimeoutMs = PROBE_TIMEOUT_MS,
  minDirectBytesPerSecond = MIN_DIRECT_BYTES_PER_SECOND,
} = {}) {
  const { probes, ranked } = await resolveVoiceSources(url, {
    env,
    fetchImpl,
    timeoutMs: probeTimeoutMs,
    minDirectBytesPerSecond,
  })
  if (!ranked.length) {
    const detail = probes.map((probe) => `${probe.label}: ${probe.error?.message ?? '不可用'}`).join('; ')
    throw Error('无法连接 GitHub 或镜像' + (detail ? `（${detail}）` : ''))
  }
  const failures = []
  for (const source of ranked) {
    log(
      `语音包下载: ${source.label}${source.id === 'direct' ? '（直连）' : '（镜像）'}，约 ${(source.bytesPerSecond / 1048576).toFixed(1)} MB/s`,
    )
    try {
      await downloadFile(source.url, file, { fetchImpl, log, onProgress, idleTimeoutMs })
      return source
    } catch (error) {
      failures.push(`${source.label}: ${error.message}`)
      log(`语音包下载失败（${source.label}）: ${error.message}`)
      await rm(file, { force: true })
    }
  }
  throw Error('语音包下载失败: ' + failures.join('; '))
}
