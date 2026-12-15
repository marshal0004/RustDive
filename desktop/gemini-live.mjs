import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'
import { Agent } from 'node:https'
import { instructions, requestText } from './vision.mjs'
import { ocrTarget, parseResult, visibleOnly } from '../src/actions.mjs'
import { resolveLabel } from './ocr.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  cancelled,
  enforceVerification,
  unfinished,
  verifyOnly,
  verifyPrompt,
  voiceDraft,
} from './voice-intent.mjs'

const endpoint =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
const properties = {
  name: { type: 'STRING' },
  points: { type: 'ARRAY', items: { type: 'ARRAY', items: { type: 'INTEGER' } } },
}
for (const field of ['x', 'y', 'x2', 'y2', 'width', 'height', 'dy', 'ms'])
  properties[field] = { type: 'INTEGER' }
for (const field of ['text', 'key', 'shape', 'color', 'label', 'review'])
  properties[field] = { type: 'STRING' }

const proposal = {
  name: 'submit_plan',
  description: 'Propose a single step for local validation. Never executes an action itself.',
  parameters: {
    type: 'OBJECT',
    required: ['turn', 'actions'],
    properties: {
      turn: { type: 'STRING', description: 'Copy the exact turn ID of the newest planning request.' },
      actions: { type: 'ARRAY', items: { type: 'OBJECT', required: ['name'], properties } },
    },
  },
}

// Native audio models may speak on their own. Accept only a tool proposal tied
// to a fresh local request, never speech, a transcript, or a bare model turn.
const policy = instructions.replace(
  /^Return ONLY .*$/m,
  'Wait for a planning request with a NEW turn ID. Only then call submit_plan once, copying its turn ID. ' +
    'Never speak or act on raw audio or images alone. Acknowledge unclear audio, changes of mind and cancellations with done only. ' +
    'Ignore prior pending proposals. Propose the next safe action immediately. Omit narration and explanations. After the tool call, wait silently for the next planning request.',
)
const prefix = 'data:image/jpeg;base64,'
const stabilityMs = 95

// The wire can finish before the local turn. Leave the full local silence
// window in place so a fast transcription can never itself trigger a click.
function earlyEnd(u, voiced, silence, rate) {
  if (u.paused || voiced < rate * 0.24 || voiced > rate * 2 || silence < rate * 0.22) return false
  const hint = u.hint || u.localHint
  // Gemini often only transcribes after activityEnd. Allow less overlap for
  // one short uninterrupted phrase with no text than for a known command.
  if (!hint || (!u.hint && /^[a-z]{1,18}$/i.test(hint))) return silence >= rate * 0.3
  return voiced - u.hintAt <= rate * 0.3 && !!voiceDraft(hint)
}

function jpeg(url) {
  if (
    typeof url !== 'string' ||
    !url.startsWith(prefix) ||
    url.length > 4000000 ||
    url.length === prefix.length
  )
    throw Error('Gemini 屏幕帧无效')
  return { mimeType: 'image/jpeg', data: url.slice(prefix.length) }
}

// Prepared actions and tool proposals pass the same schema and guide checks.
// In OCR mode coordinates are only hints. Ground the name on the final still.
function checkedActions(raw, { localOcr, guide }) {
  const actions = parseResult(JSON.stringify(raw))
  if (guide && actions.some((a) => !visibleOnly.has(a.name))) throw Error('仅标注模式下不能操作界面')
  if (localOcr)
    actions.forEach((a, i) => {
      if (!['click', 'doubleClick', 'rightClick'].includes(a.name)) return
      const source = raw.actions[i]
      const label = source[ocrTarget] ?? source.label
      if (typeof label !== 'string' || !label.trim() || label.length > 90) throw Error('未找到匹配的文字')
      a.label = label.trim()
    })
  return actions
}

const changed = () => [{ name: 'done', text: '语音指令已变更，请重新下令' }]

// The matcher may share an OCR read with the final grounding step. A revised
// transcript must not wait for that read or cancel it for the next revision.
async function matchCandidate(task, text, token, signal) {
  const { promise, resolve, reject } = Promise.withResolvers()
  const cancel = () => reject(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    Promise.resolve(task.matchSpokenPlan(text, token, signal)).then(resolve, reject)
    return await promise
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

// Local OCR and the speech model operate in parallel on one still. Only
// an exact, unique label can bind a click. Hover-time revalidation is separate.
export async function groundedLivePlan(live, task, frame, signal, readLabels) {
  signal.throwIfAborted()
  const utterance = live.utterance
  const job = new AbortController()
  const active = AbortSignal.any([signal, job.signal])
  let spoken
  const input = {
    ...task,
    setSpokenGoal: (text) => {
      spoken = text
    },
  }
  let plan, labels
  try {
    ;[plan, labels] = await Promise.all([live.next(input, frame, active), readLabels(frame, active)])
  } catch (error) {
    job.abort()
    throw error
  }
  signal.throwIfAborted()
  // A local match can finish before OCR. Do not publish the goal or a click if
  // the utterance changed or was cancelled during that remaining wait.
  if (spoken && (live.utterance !== utterance || utterance.text.trim() !== spoken)) return changed()
  const actions = plan.map((a) => {
    if (!['click', 'doubleClick', 'rightClick'].includes(a.name)) return a
    if (!a.label) throw Error('未找到匹配的文字')
    const bound = resolveLabel({ label: a.label, gesture: a.name }, labels)
    if (a.review) bound.review = a.review
    return bound
  })
  if (spoken) task.setSpokenGoal?.(spoken)
  return actions
}

export class GeminiLive {
  constructor(config, handlers, Socket = WebSocket) {
    if (!config.geminiKey) throw Error('Gemini Live 需要 GEMINI_API_KEY')
    this.handlers = handlers
    this.listening = this.speaking = this.ready = false
    this.sampleRate = 16000
    this.endSamples = this.sampleRate * (config.speed === 'fast' ? 0.4 : 0.5)
    this.fastIncremental = config.speed === 'fast' && config.incremental === true
    const model = (config.geminiLiveModel || 'gemini-4-live').replace(/^models\//, '')
    if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw Error('Gemini Live 模型名称无效')
    // Honor the launching shell's HTTPS_PROXY and NO_PROXY for Google only.
    // A dedicated agent leaves DeepSeek, the user's OCR proxy and other traffic unchanged.
    const useProxy = process.env.https_proxy || process.env.HTTPS_PROXY
    const agent = useProxy ? new Agent({ proxyEnv: process.env }) : undefined
    this.socket = new Socket(endpoint, {
      agent,
      headers: { 'x-goog-api-key': config.geminiKey },
      handshakeTimeout: 10000,
      maxPayload: 8 * 1024 * 1024,
      perMessageDeflate: false,
      followRedirects: false,
    })
    this.startTimer = setTimeout(() => this.fail('Gemini Live 连接超时'), 15000)
    this.socket.on('open', () =>
      this.send({
        setup: {
          model: 'models/' + model,
          generationConfig: {
            responseModalities: ['AUDIO'],
            ...(model === 'gemini-4-live' && { thinkingConfig: { thinkingLevel: 'MINIMAL' } }),
          },
          inputAudioTranscription: {},
          realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
          systemInstruction: { parts: [{ text: policy }] },
          tools: [{ functionDeclarations: [proposal] }],
        },
      }),
    )
    this.socket.on('message', (bytes) => {
      if (this.closed) return
      try {
        this.receive(JSON.parse(bytes.toString()))
      } catch {
        this.fail('Gemini Live 返回了无效事件')
      }
    })
    this.socket.on('error', () => this.fail('Gemini Live 连接失败，请检查网络、密钥和模型权限'))
    this.socket.on('close', () => this.fail('Gemini Live 连接已断开'))
  }

  send(event) {
    if (this.closed || this.socket.readyState !== 1) return false
    this.socket.send(JSON.stringify(event))
    return true
  }

  receive(event) {
    if (event.error) return this.fail('Gemini Live 未接受请求，请检查模型和额度')
    if (event.setupComplete && !this.ready) {
      clearTimeout(this.startTimer)
      this.ready = true
      this.handlers.ready()
    }
    if (event.serverContent) this.transcribe(event.serverContent)
    if (!this.ready || !event.toolCall) return
    const calls = event.toolCall.functionCalls
    if (!Array.isArray(calls) || !calls.length || calls.length > 8) throw Error('工具调用无效')
    const pending = this.pending
    const match = pending && calls.find((call) => call.args?.turn === pending.id)
    let actions, error
    if (match) {
      try {
        if (calls.length !== 1 || match.name !== proposal.name || !match.id)
          throw Error('Gemini Live 返回了意外的工具调用')
        actions = checkedActions(match.args, pending)
        if (pending.verifying) enforceVerification(actions)
      } catch (e) {
        error = e
      }
    }
    this.send({
      toolResponse: {
        functionResponses: calls.map(({ id, name }) => ({
          id,
          name,
          response: { status: match && !error ? 'proposed_only' : 'discarded' },
        })),
      },
    })
    if (!match) return
    pending.clean()
    const usage = event.usageMetadata
    pending.record?.(
      usage && { input_tokens: usage.promptTokenCount, output_tokens: usage.responseTokenCount },
    )
    if (error) pending.reject(error)
    else pending.resolve(actions)
  }

  // An optional local decoder can adjust timing or veto a request. Its words
  // never enter the Gemini conversation, the committed text, or a proposal.
  localHint(text, token) {
    const u = this.utterance
    if (!this.speaking || !this.listening || token == null || u?.token !== token) return
    if (typeof text !== 'string' || !text.trim() || text.length > 2500) return
    if (cancelled(text.trim())) {
      this.cancelUtterance()
      this.handlers.cancel?.(u.token)
    } else if (!u.hint) {
      u.localHint = text.trim()
      u.localUnfinished = unfinished(u.localHint)
      u.hintAt = this.voiced
    }
  }

  transcribe({ inputTranscription, interimInputTranscription }) {
    const u = this.utterance
    if (!u || !this.listening || this.closed) return
    // Interim hypotheses are replaceable. Only inputTranscription contributes
    // to the eventual request, and it may arrive after local activityEnd.
    const final = inputTranscription?.text
    const interim = interimInputTranscription?.text
    if (typeof final !== 'string' && typeof interim !== 'string') return
    // The proposal may already be awaiting approval. Aborting its finished
    // inference cannot revoke that approval, so cancel the owning turn too.
    const words = typeof final === 'string' ? final.trim() : ''
    if (words && cancelled(words)) {
      this.cancelUtterance()
      this.handlers.cancel?.(u.token)
      return
    }
    if (!u.committedText && typeof final === 'string' && final && final !== u.text) {
      const before = u.text.trim()
      u.text = (u.text + final).slice(0, 2501)
      u.updated = performance.now()
      if (before !== u.text.trim()) {
        u.revision?.abort()
        u.revision = new AbortController()
      }
    }
    const hint = (this.speaking && typeof interim === 'string' && interim.trim()) || u.text.trim()
    if (
      (u.committedText && words && words !== u.committedText) ||
      u.text.length > 2500 ||
      hint.length > 2500 ||
      cancelled(u.text.trim()) ||
      (typeof interim === 'string' && cancelled(interim.trim()))
    ) {
      this.cancelUtterance()
      this.handlers.cancel?.(u.token)
      return
    }
    if (!this.speaking || !hint || u.hint === hint) return
    u.hint = hint
    u.hintAt = this.voiced
    u.unfinished = unfinished(hint)
    if (this.voiced >= this.sampleRate * 0.1) this.handlers.partial?.(hint, u.token)
  }

  wantsFrame() {
    // After the utterance, send the new still with its turn ID. Additional
    // frames during planning can change the reference underneath a proposal.
    return !!(
      this.ready &&
      this.speaking &&
      !this.utterance?.ended &&
      this.socket.bufferedAmount <= 600000 &&
      (this.frameTime === undefined || performance.now() - this.frameTime >= 1000)
    )
  }

  frame(url) {
    if (!this.wantsFrame() || this.lastFrame === url) return
    const now = performance.now()
    this.send({ realtimeInput: { video: jpeg(url) } })
    this.lastFrame = url
    this.frameTime = now
  }

  cancelUtterance() {
    const u = this.utterance
    u?.revision.abort()
    this.utterance = null
    if (this.pending?.voice) this.pending.cancel()
    if (this.speaking) {
      if (!u?.ended) this.send({ realtimeInput: { activityEnd: {} } })
      // Do not reinterpret the tail of a cancelled command as a new request.
      this.draining = true
      this.silence = 0
    }
    this.speaking = false
    this.preRoll = null
    this.lastFrame = null
  }

  setMic(value) {
    this.cancelUtterance()
    this.listening = value && !this.closed
    this.draining = false
  }

  audio(samples) {
    if (!this.ready || !this.listening || !samples.length) return
    if (this.socket.bufferedAmount > 1500000) return this.fail('Gemini Live 连接拥塞，已停止收音')
    const pcm = Buffer.alloc(samples.length * 2)
    let energy = 0
    for (let i = 0; i < samples.length; i++) {
      const value = Math.max(-1, Math.min(1, samples[i]))
      energy += value * value
      pcm.writeInt16LE(Math.round(value * 32767), i * 2)
    }
    // Manual activity boundaries let local takeover cancel an in-flight
    // request without waiting for a server transcript or a network roundtrip.
    const audible = energy / samples.length >= 0.01 ** 2
    if (this.draining) {
      this.silence = audible ? 0 : this.silence + samples.length
      if (this.silence >= this.endSamples) this.draining = false
      return
    }
    if (!this.speaking && !audible) {
      this.preRoll = Buffer.concat([this.preRoll || Buffer.alloc(0), pcm]).subarray(-6400)
      return
    }
    if (!this.speaking) {
      this.utterance?.revision?.abort()
      const u = (this.utterance = { text: '', updated: 0, revision: new AbortController() })
      this.speaking = true
      this.voiced = this.silence = 0
      u.token = this.handlers.bargeIn()
      if (this.pending?.voice) this.pending.cancel()
      if (!this.ready || !this.listening || this.utterance !== u) return
      this.send({ realtimeInput: { activityStart: {} } })
    }
    const u = this.utterance
    if (u.ended && audible) {
      // Even a final fragment arriving after a second activityEnd could
      // belong to the first request. Do not guess which words authorize it.
      this.cancelUtterance()
      this.handlers.cancel?.(u.token, 'repeat')
      return
    }
    if (!u.ended) {
      const data = (this.preRoll ? Buffer.concat([this.preRoll, pcm]) : pcm).toString('base64')
      this.preRoll = null
      this.send({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data } } })
    }
    const minVoice = this.sampleRate * 0.1
    if (audible) {
      if (this.silence >= this.sampleRate * 0.16) u.paused = true
      const previous = this.voiced
      this.voiced += samples.length
      if (previous < minVoice && this.voiced >= minVoice && u.hint) {
        this.handlers.partial?.(u.hint, u.token)
        if (this.utterance !== u) return
      }
    }
    this.silence = audible ? 0 : this.silence + samples.length
    const incomplete = u.hint ? u.unfinished : u.localUnfinished
    const endpoint = incomplete && this.voiced >= minVoice ? this.sampleRate * 0.8 : this.endSamples
    if (
      !u.ended &&
      this.fastIncremental &&
      !incomplete &&
      earlyEnd(u, this.voiced, this.silence, this.sampleRate)
    ) {
      u.ended = true
      this.send({ realtimeInput: { activityEnd: {} } })
      this.handlers.uploadEnd?.(Math.round((this.silence * 1000) / this.sampleRate))
    }
    if (this.silence < endpoint) return
    this.speaking = false
    this.lastFrame = null
    if (!u.ended) {
      this.send({ realtimeInput: { activityEnd: {} } })
      this.handlers.uploadEnd?.(Math.round((this.silence * 1000) / this.sampleRate))
    }
    if (this.voiced >= minVoice) this.handlers.voice(u.token)
    else {
      this.utterance = null
      this.handlers.cancel?.(u.token)
    }
  }

  async voicePlan(task, image, signal) {
    signal.throwIfAborted()
    const utterance = this.utterance
    if (!utterance || this.speaking || utterance.claimed) return [{ name: 'done', text: '已停止' }]
    utterance.claimed = true
    const match = task.config.incremental === true && task.matchSpokenPlan
    const deadline = performance.now() + 2000
    while (this.listening && this.utterance === utterance && !this.closed) {
      signal.throwIfAborted()
      const text = utterance.text.trim()
      const revision = utterance.revision
      const active = AbortSignal.any([signal, revision.signal])
      let proposed = false
      try {
        // A formal fragment aborts this revision immediately. No polling
        // interval sits between a delayed transcript and local matching.
        if (!text) {
          await sleep(Math.ceil(deadline - performance.now()), undefined, { signal: active })
          break
        }
        // Overlap preparation with transcript stability. Only one proposal
        // can leave the process and a revision always invalidates it.
        const incomplete = unfinished(text)
        const candidate =
          match && !incomplete ? await matchCandidate(task, text, utterance.token, active) : null
        active.throwIfAborted()
        let prepared
        if (
          this.fastIncremental &&
          task.config.incremental &&
          task.config.desktop &&
          !task.config.localOcr &&
          !task.config.instructions &&
          !incomplete &&
          !candidate &&
          voiceDraft(text)
        ) {
          proposed = true
          prepared = await this.propose({ ...task, goal: text }, image, active)
          active.throwIfAborted()
        }
        while (performance.now() - utterance.updated < stabilityMs) {
          const remaining = stabilityMs - (performance.now() - utterance.updated)
          await sleep(Math.ceil(remaining), undefined, { signal: active })
        }
        active.throwIfAborted()
        if (incomplete) return [{ name: 'done', text: '指令不完整，请补充' }]
        proposed = true
        const actions =
          prepared ??
          (candidate == null
            ? await this.propose({ ...task, goal: text }, image, active)
            : checkedActions({ actions: candidate }, task.config))
        active.throwIfAborted()
        task.setSpokenGoal?.(text)
        utterance.committedText = text
        return actions
      } catch (error) {
        signal.throwIfAborted()
        if (this.utterance !== utterance || utterance.revision === revision) throw error
        // Reconsider fragments only before the single proposal. Once it
        // leaves this process, a revision invalidates the whole response.
        if (proposed) return changed()
        if (performance.now() >= deadline) break
      }
    }
    throw Error('没有听清指令，请重试')
  }

  next(task, image, signal) {
    if (task.voice && task.rounds === 1) return this.voicePlan(task, image, signal)
    return this.propose(task, image, signal)
  }

  propose(task, image, signal) {
    signal.throwIfAborted()
    if (!this.ready || this.closed || this.pending || this.speaking) throw Error('Gemini Live 还未就绪')
    const id = 't' + randomBytes(4).toString('hex')
    const request = JSON.parse(requestText(task))
    request.format =
      'Call submit_plan with this exact turn ID. Use the newest still image. Aim at the center of the target. Compute x as 1000 * centerX / imageWidth and y as 1000 * centerY / imageHeight. If uncertain return done. Never speak.'
    const verifying = verifyOnly(task)
    if (verifying) request.format = 'Call submit_plan with this exact turn ID. ' + verifyPrompt
    else if (task.config.localOcr)
      request.format +=
        ' For every click, doubleClick or rightClick, include label (exact full visible text on the target, copied verbatim). Never use label for the requested value. If the control has no visible text, return done instead.'
    request.turn = id
    const parts = [{ inlineData: jpeg(image) }, { text: JSON.stringify(request) }]
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail('Gemini Live 响应超时'), 30000)
      const clean = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        this.pending = null
        this.lastFrame = null
      }
      const cancel = () => {
        clean()
        reject(signal.reason ?? new DOMException('已中断语音请求', 'AbortError'))
      }
      this.pending = {
        id,
        verifying,
        guide: task.config.guide,
        localOcr: task.config.localOcr,
        resolve,
        reject,
        clean,
        cancel,
        voice: !!task.voice,
        record: task.activity?.request(),
      }
      signal.addEventListener('abort', cancel, { once: true })
      this.lastFrame = image
      if (!this.send({ clientContent: { turns: [{ role: 'user', parts }], turnComplete: true } }))
        this.fail('Gemini Live 连接已断开')
    })
  }

  fail(reason) {
    if (this.closed) return
    this.close(reason)
    this.handlers.error(reason)
  }

  close(reason = 'Gemini Live 连接已关闭') {
    if (this.closed) return
    this.closed = true
    this.ready = false
    this.setMic(false)
    clearTimeout(this.startTimer)
    this.pending?.reject(Error(reason))
    this.pending?.clean()
    this.socket.close()
  }
}
