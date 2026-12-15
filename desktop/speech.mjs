import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'

export const modelName = 'sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05'
export const modelSha256 = '8a6fca056e1a342546edd78be4d50274e2c01898e7b8ae8fc336f6410319c399'
export const voiceHome = join(homedir(), '.cache', 'open-skydive')
export const defaultModel = join(voiceHome, modelName)

export function modelFiles(dir = defaultModel) {
  if (!existsSync(dir)) return
  const names = readdirSync(dir)
  const files = { tokens: join(dir, 'tokens.txt') }
  for (const component of ['encoder', 'decoder', 'joiner']) {
    const match = names.find((s) => s.startsWith(component) && s.endsWith('.onnx'))
    if (!match) return
    files[component] = join(dir, match)
  }
  if (existsSync(files.tokens)) return files
}

export function endpointSilence(speed) {
  return speed === 'fast' ? 0.32 : 0.55
}

export class Speech {
  constructor(dir, onText, speed = 'normal') {
    const files = modelFiles(dir)
    if (!files) throw Error('缺少本地语音包，请运行 npm run voice:install')
    const { tokens, ...transducer } = files
    const { OnlineRecognizer } = createRequire(import.meta.url)('sherpa-onnx-node')
    this.recognizer = new OnlineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: { transducer, tokens, numThreads: 2, provider: 'cpu', debug: 0 },
      decodingMethod: 'greedy_search',
      enableEndpoint: true,
      rule1MinTrailingSilence: 1.5,
      rule2MinTrailingSilence: endpointSilence(speed),
      rule3MinUtteranceLength: 18,
    })
    this.onText = onText
    this.reset()
  }

  reset() {
    this.stream = this.recognizer.createStream()
    this.last = ''
  }

  push(samples) {
    const { recognizer: decoder, stream } = this
    stream.acceptWaveform({ sampleRate: 16000, samples })
    while (decoder.isReady(stream)) {
      decoder.decode(stream)
      const { text } = decoder.getResult(stream)
      const clean = text.trim()
      if (clean && clean !== this.last) {
        this.last = clean
        this.onText(clean, false)
      }
      if (decoder.isEndpoint(stream)) {
        if (this.last) this.onText(this.last, true)
        decoder.reset(stream)
        this.last = ''
      }
    }
  }
}
