// Opt-in, billable integration check. Use only synthetic fixtures. No microphone,
// screen capture, desktop driver, or action executor is involved.
import { readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { loadConfig } from '../desktop/config.mjs'
import { GeminiLive, groundedLivePlan } from '../desktop/gemini-live.mjs'
import { IncrementalPlan, singleBrainRoute } from '../desktop/incremental.mjs'
import { SpeechTurns } from '../desktop/duplex.mjs'
import { DuplexPreview } from '../desktop/duplex-preview.mjs'
import { createOcrReader, recognize } from '../desktop/ocr.mjs'
import { SpeechPool } from '../desktop/speech-pool.mjs'
import { modelFiles } from '../desktop/speech.mjs'

const usage = `node tools/check-duplex-live.mjs --env .env --audio command.wav --image fixture.jpg
  [--incremental] [--local-hints] [--speed fast|normal] [--model gemini-…] [--target left,top,right,bottom]
Sends one synthetic spoken click command and JPEG to Gemini Live. API charges may apply.
Audio: 16 kHz mono PCM16 LE WAV or raw .pcm/.s16le/.raw, max 30 seconds.
Target: optional expected click bounds in 0–1000 coordinates, never sent to Gemini.
Local hints: use the installed speech pack and Tesseract on these fixtures only.
Incremental: use the final Gemini transcript and local OCR. Requires Tesseract.
Routes: earlyMatch (located during speech), directMatch (matched after speech),
or modelProposal (explicit Gemini tool request). Every route still uses Gemini Live audio.
Times: milliseconds from test start. Local hints warm up before connecting. Only a proposed click is checked, never executed.`

function pcm(bytes, path) {
  if (bytes.toString('ascii', 0, 4) !== 'RIFF') {
    if (/\.(pcm|s16le|raw)$/i.test(path)) return bytes
    throw Error()
  }
  if (bytes.toString('ascii', 8, 12) !== 'WAVE') throw Error()
  // Skip ancillary chunks such as LIST instead of assuming a 44-byte header.
  let valid = false
  for (let i = 12; i + 8 <= bytes.length;) {
    const id = bytes.toString('ascii', i, i + 4)
    const size = bytes.readUInt32LE(i + 4)
    i += 8
    if (i + size > bytes.length) throw Error()
    if (id === 'fmt ') {
      valid =
        size >= 16 &&
        bytes.readUInt16LE(i) === 1 &&
        bytes.readUInt16LE(i + 2) === 1 &&
        bytes.readUInt32LE(i + 4) === 16000 &&
        bytes.readUInt16LE(i + 14) === 16
    }
    if (id === 'data' && valid) return bytes.subarray(i, i + size)
    i += size + (size % 2)
  }
  throw Error()
}

function samples(path) {
  if (statSync(path).size > 1024 * 1024) throw Error()
  const data = pcm(readFileSync(path), path)
  if (!data.length || data.length % 2 || data.length > 30 * 32000) throw Error()
  // Append one second of silence so even the extended endpoint can fire.
  const audio = new Float32Array(data.length / 2 + 16000)
  for (let i = 0; i < data.length; i += 2) audio[i / 2] = data.readInt16LE(i) / 32768
  return audio
}

function targetBounds(value) {
  if (value === undefined) return [0, 0, 1000, 1000]
  const bounds = value.split(',')
  if (bounds.length !== 4 || !bounds.every((n) => /^\d+$/.test(n) && Number(n) <= 1000)) throw Error()
  const [l, t, r, b] = bounds.map(Number)
  if (l >= r || t >= b) throw Error()
  return [l, t, r, b]
}

async function replay(config, audio, image, report) {
  const ms = report.ms
  const start = performance.now()
  const elapsed = () => Math.round(performance.now() - start)
  // A first transcript may arrive after the endpoint, when no preview is emitted.
  class TimedLive extends GeminiLive {
    send(event) {
      if (event.realtimeInput?.activityEnd) ms.networkEnd ??= elapsed()
      return super.send(event)
    }

    transcribe(event) {
      if (event.interimInputTranscription?.text?.trim()) ms.firstInterim ??= elapsed()
      if (event.inputTranscription?.text?.trim()) ms.firstTranscript ??= elapsed()
      super.transcribe(event)
    }
  }

  let live, turns, matched
  const controller = new AbortController()
  const { signal } = controller
  const pool = new SpeechPool()
  const hints = report.localHints
    ? {
        start: (onText) =>
          pool.start({
            path: config.voicePath,
            speed: config.speed,
            onText,
            onError: () => {
              report.decoderFailed = true
            },
          }),
        stop: () => pool.stop(),
      }
    : null
  const mark = ({ name, x, y }) => {
    if (name !== 'mark') return
    ms.firstPreview ??= elapsed()
    report.preview = { x, y }
  }
  const preview = new DuplexPreview({
    focus: () => (hints ? 'synthetic' : null),
    scan: (signal) => recognize(image, signal, config.ocrLang),
    mark,
    clear() {},
  })
  const settings = report.incremental
    ? { mode: 'live', liveProvider: 'gemini', incremental: true, desktop: true, localOcr: true }
    : {}
  const ocr = createOcrReader()
  const id = createHash('sha256').update(image).digest('hex')
  function prepare(turn) {
    if (!settings.incremental) return
    return new IncrementalPlan({
      route: singleBrainRoute(settings),
      settings,
      focus: () => 'synthetic',
      hint: (text) => live.localHint(text, turn),
      preview: mark,
      stage() {},
      timing(event) {
        if (event === 'earlyTarget') ms.earlyTarget ??= elapsed()
        if (event === 'earlyMatch' || event === 'directMatch') matched = { event, at: elapsed() }
      },
      read: async (active) => ({ id, labels: await ocr.scan(image, active, config.ocrLang) }),
    })
  }

  function propose() {
    ms.endpoint = elapsed()
    report.stage = 'transcription'
    const task = {
      config: settings,
      voice: true,
      rounds: 1,
      history: [],
      setSpokenGoal() {
        // A revision can discard a tentative match before stability or final
        // binding. Report only the path that produced a validated proposal.
        ms.proposed = elapsed()
        if (ms.submitted !== undefined) report.route = 'modelProposal'
        else if (matched) {
          report.route = matched.event
          ms[matched.event] = matched.at
        }
      },
      activity: {
        request() {
          ms.submitted = elapsed()
          report.stage = 'proposal'
        },
      },
    }
    if (!settings.incremental) return live.next(task, image, signal)
    const draft = turns.current.draft
    // Share one final OCR result between the local match and label binding,
    // just as the desktop host does. Expected bounds never enter this path.
    const reading = ocr.scan(image, signal, config.ocrLang).then((labels) => {
      ms.ocrReady = elapsed()
      return labels
    })
    task.matchSpokenPlan = async (text, turn, active) => {
      if (turn !== turns.current || turn.draft !== draft) return null
      return draft.match(text, { id, labels: await reading }, active)
    }
    return groundedLivePlan(live, task, image, signal, () => reading)
  }

  async function feed() {
    ms.ready = elapsed()
    live.setMic(true)
    const playback = performance.now()
    for (let i = 0; i < audio.length; i += 160) {
      await sleep(playback + (i + 160) / 16 - performance.now())
      if (live.closed) return
      const packet = audio.slice(i, i + 160)
      live.audio(packet)
      if (turns.current?.hints) pool.push(packet)
      if (ms.endpoint !== undefined) return
      if (live.speaking && !live.silence) ms.lastVoiced = elapsed()
      if (live.wantsFrame()) live.frame(image)
    }
    report.stage = 'no-speech'
    throw Error()
  }

  try {
    if (hints) {
      report.stage = 'warmup'
      await new Promise((resolve, reject) =>
        pool.start({
          path: config.voicePath,
          speed: config.speed,
          onText() {},
          onReady: resolve,
          onError: reject,
        }),
      )
      pool.stop()
      ms.decoderReady = elapsed()
      report.stage = 'connection'
    }
    return await new Promise((resolve, reject) => {
      turns = new SpeechTurns({
        timing() {},
        takeover() {},
        transcript: (_, final) => {
          if (!final) ms.firstPartial ??= elapsed()
        },
        prepare,
        preview,
        stop: () => reject(),
        submit: () => propose().then(resolve, reject),
      })
      live = new TimedLive(config, {
        ready: () => {
          report.stage = 'audio'
          feed().catch(reject)
        },
        bargeIn: () => {
          ms.speech = elapsed()
          return turns.begin(hints)
        },
        partial: (text, turn) => turns.partial(text, turn),
        cancel: (turn) => {
          report.stage = 'cancelled'
          turns.cancel(turn)
          reject()
        },
        error: () => reject(),
        voice: (turn) => turns.finish(turn),
      })
    })
  } finally {
    ms.finished = elapsed()
    controller.abort()
    turns?.reset()
    ocr.clear()
    pool.close()
    live?.close()
  }
}

const report = { ok: false, stage: 'arguments', ms: {} }
try {
  const string = { type: 'string' }
  const { values } = parseArgs({
    options: {
      env: string,
      audio: string,
      image: string,
      target: string,
      model: string,
      speed: string,
      help: { type: 'boolean' },
      incremental: { type: 'boolean' },
      'local-hints': { type: 'boolean' },
    },
  })
  if (values.help) {
    console.log(usage)
    process.exit(0)
  }
  if (!values.env || !values.audio || !values.image) throw Error()
  const [left, top, right, bottom] = targetBounds(values.target)
  if (values.speed && !['fast', 'normal'].includes(values.speed)) throw Error()
  if (values.model && !/^gemini-[a-zA-Z0-9._-]+$/.test(values.model)) throw Error()
  report.speed = values.speed || 'fast'
  report.targetBounds = values.target ? [left, top, right, bottom] : null
  report.stage = 'audio-format'
  const audio = samples(values.audio)
  report.stage = 'jpeg'
  if (statSync(values.image).size > 2999900) throw Error()
  const jpeg = readFileSync(values.image)
  if (jpeg.readUInt16BE() !== 0xffd8 || jpeg.readUInt16BE(jpeg.length - 2) !== 0xffd9) throw Error()
  const image = 'data:image/jpeg;base64,' + jpeg.toString('base64')
  report.stage = 'config'
  const { geminiKey, geminiLiveModel, voicePath, ocrLang } = loadConfig(values.env, {})
  report.incremental = !!values.incremental
  report.localHints = !!values['local-hints']
  if (report.localHints && !modelFiles(voicePath)) throw Error()
  if (!geminiKey) throw Error()
  report.model = values.model || geminiLiveModel
  report.stage = 'connection'
  const config = {
    geminiKey,
    geminiLiveModel: report.model,
    speed: report.speed,
    incremental: report.incremental,
    voicePath,
    ocrLang,
  }
  const actions = await replay(config, audio, image, report)
  report.actions = actions.map(({ name, x, y }) => ({ name, x, y }))
  const [{ name, x, y }] = actions
  report.ok = actions.length === 1 && name === 'click' && x >= left && x <= right && y >= top && y <= bottom
  report.stage = report.ok ? 'proposed' : 'unexpected-action'
} catch {
  // Never log configuration, transcripts, response bodies or exception details.
  if (report.stage === 'arguments') console.error(usage)
}
console.log(JSON.stringify(report, null, 2))
if (!report.ok) process.exitCode = 1
