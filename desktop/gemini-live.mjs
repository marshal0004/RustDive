import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'
import { Agent } from 'node:https'
import { instructions, requestText } from './vision.mjs'
import { parseResult, visibleOnly } from '../src/actions.mjs'
import { resolveLabel } from './ocr.mjs'
import { setTimeout as sleep } from 'node:timers/promises'
import { withdrawn } from '../src/local.mjs'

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
    'Ignore all prior pending proposals. After calling the tool, wait silently for the next planning request.',
)
const prefix = 'data:image/jpeg;base64,'

// These are conservative hints, not an alternative to a complete transcription.
// Only extend the silence window. A partial can never authorize an action.
function unfinished(text) {
  return (
    /(?:帮我把|请把|导出为|保存为|然后|接着|并且|[，,、…]|\.{3})$/.test(text) ||
    /^(?:please|(?:please )?click)$/i.test(text) ||
    /\b(?:then|click (?:on|(?:on )?the)|(?:export|save) .+ as)$/i.test(text)
  )
}

function cancelled(text) {
  return (
    withdrawn(text) ||
    /(?:^|[，,。.!！?？\s])(?:请?(?:停|停下|停止|暂停)(?:操作|执行)?|pause)[。.!！?？]*$/i.test(text)
  )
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

// Local OCR and the speech model operate in parallel on one still. Only
// an exact, unique label can bind a click. Hover-time revalidation is separate.
export async function groundedLivePlan(live, task, frame, signal, readLabels) {
  signal.throwIfAborted()
  const [plan, labels] = await Promise.all([live.next(task, frame, signal), readLabels(frame, signal)])
  signal.throwIfAborted()
  return plan.map((a) => {
    if (!['click', 'doubleClick', 'rightClick'].includes(a.name)) return a
    if (!a.label) throw Error('未找到匹配的文字')
    const bound = resolveLabel({ label: a.label, gesture: a.name }, labels)
    if (a.review) bound.review = a.review
    return bound
  })
}

export class GeminiLive {
  constructor(config, handlers, Socket = WebSocket) {
    if (!config.geminiKey) throw Error('Gemini Live 需要 GEMINI_API_KEY')
    this.handlers = handlers
    this.listening = this.speaking = this.ready = false
    this.sampleRate = 16000
    this.endSamples = this.sampleRate * (config.speed === 'fast' ? 0.4 : 0.5)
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
          generationConfig: { responseModalities: ['AUDIO'] },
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
        actions = parseResult(JSON.stringify(match.args))
        if (pending.pinToText)
          actions.forEach((a, i) => {
            if (!['click', 'doubleClick', 'rightClick'].includes(a.name)) return
            const label = match.args.actions[i].label
            if (typeof label !== 'string' || !label.trim() || label.length > 90)
              throw Error('未找到匹配的文字')
            a.label = label.trim()
          })
        if (pending.guide && actions.some((a) => !visibleOnly.has(a.name)))
          throw Error('仅标注模式下不能操作界面')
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

  transcribe({ inputTranscription, interimInputTranscription }) {
    const u = this.utterance
    if (!u || !this.listening || this.closed) return
    // Interim hypotheses are replaceable. Only inputTranscription contributes
    // to the eventual request, and it may arrive after local activityEnd.
    const final = inputTranscription?.text
    const interim = interimInputTranscription?.text
    if (typeof final !== 'string' && typeof interim !== 'string') return
    if (typeof final === 'string' && final && final !== u.text) {
      u.text = (u.text + final).slice(0, 2501)
      u.updated = performance.now()
    }
    const hint = (this.speaking && typeof interim === 'string' && interim.trim()) || u.text.trim()
    if (!hint && !u.text) return
    if (u.text.length > 2500 || hint.length > 2500 || cancelled(hint) || cancelled(u.text.trim())) {
      this.cancelUtterance()
      this.handlers.cancel?.(u.token)
      return
    }
    if (!this.speaking || !hint || u.hint === hint) return
    u.hint = hint
    u.unfinished = unfinished(hint)
    if (this.voiced >= this.sampleRate * 0.1) this.handlers.partial?.(hint, u.token)
  }

  wantsFrame() {
    // After the utterance, send the new still with its turn ID. Additional
    // frames during planning can change the reference underneath a proposal.
    return !!(
      this.ready &&
      this.speaking &&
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
    this.utterance = null
    if (this.pending?.voice) this.pending.cancel()
    if (this.speaking) {
      this.send({ realtimeInput: { activityEnd: {} } })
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
      const u = (this.utterance = { text: '', updated: 0 })
      this.speaking = true
      this.voiced = this.silence = 0
      u.token = this.handlers.bargeIn()
      if (this.pending?.voice) this.pending.cancel()
      if (!this.ready || !this.listening || this.utterance !== u) return
      this.send({ realtimeInput: { activityStart: {} } })
    }
    const data = (this.preRoll ? Buffer.concat([this.preRoll, pcm]) : pcm).toString('base64')
    this.preRoll = null
    this.send({ realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data } } })
    const u = this.utterance
    const minVoice = this.sampleRate * 0.1
    if (audible) {
      const previous = this.voiced
      this.voiced += samples.length
      if (previous < minVoice && this.voiced >= minVoice && u.hint) {
        this.handlers.partial?.(u.hint, u.token)
        if (this.utterance !== u) return
      }
    }
    this.silence = audible ? 0 : this.silence + samples.length
    // Keep the original endpoint when live ASR has not produced any hints.
    const endpoint = u.unfinished && this.voiced >= minVoice ? this.sampleRate * 0.8 : this.endSamples
    if (this.silence < endpoint) return
    this.speaking = false
    this.lastFrame = null
    this.send({ realtimeInput: { activityEnd: {} } })
    if (this.voiced >= minVoice) this.handlers.voice(u.token)
    else {
      this.utterance = null
      this.handlers.cancel?.(u.token)
    }
  }

  async voicePlan(task, image, signal) {
    signal.throwIfAborted()
    const utterance = this.utterance
    if (!utterance || this.speaking) return [{ name: 'done', text: '已停止' }]
    const start = performance.now()
    while (this.listening && this.utterance === utterance && !this.closed) {
      signal.throwIfAborted()
      const text = utterance.text.trim()
      if (text && performance.now() - utterance.updated >= 95) {
        if (unfinished(text)) return [{ name: 'done', text: '指令不完整，请补充' }]
        const actions = await this.propose({ ...task, goal: text }, image, signal)
        signal.throwIfAborted()
        if (this.utterance !== utterance || utterance.text.trim() !== text)
          return [{ name: 'done', text: '语音指令已变更，请重新下令' }]
        // Follow-up frames may only reuse a request after validation.
        task.setSpokenGoal?.(text)
        return actions
      }
      if (performance.now() - start >= 2000) break
      await sleep(20, undefined, { signal })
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
    if (task.config.localOcr)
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
        guide: task.config.guide,
        pinToText: task.config.localOcr,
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
