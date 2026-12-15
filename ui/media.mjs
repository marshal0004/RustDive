const video = document.createElement('video')
video.muted = true
const canvas = document.createElement('canvas')
let capture,
  active,
  microphone,
  audioContext,
  deviceRun = 0
const stopTracks = (s) => s?.getTracks().forEach((t) => t.stop())

export function endCapture() {
  active = null
  capture = null
  stopTracks(video.srcObject)
  video.srcObject = null
  canvas.width = canvas.height = 0
}

async function openVideo(id) {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 8, max: 12 } },
    audio: false,
  })
  if (active !== id) {
    stopTracks(stream)
    throw Error('已取消共享')
  }
  video.srcObject = stream
  stream.getVideoTracks()[0].onended = () => {
    if (active === id) {
      endCapture()
      window.sky.call('fault', '已停止共享屏幕')
    }
  }
  await video.play()
}

export async function getFrame() {
  if (!capture) {
    const id = (active = {})
    capture = openVideo(id).catch((e) => {
      if (active === id) endCapture()
      throw Error('无法读取屏幕，请检查“屏幕录制”权限并重启 (' + e.name + ')')
    })
  }
  const pending = capture
  await pending
  if (pending !== capture || !video.videoWidth) throw Error('屏幕共享已结束')
  const scale = Math.min(1440 / video.videoWidth, 960 / video.videoHeight, 1)
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  canvas.getContext('2d', { alpha: false }).drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.78)
}

export function endMic() {
  deviceRun++
  stopTracks(microphone)
  microphone = null
  if (audioContext) audioContext.close().catch(() => {})
  audioContext = null
}
export async function openMic(rate) {
  const run = ++deviceRun
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  })
  if (run !== deviceRun) {
    stopTracks(stream)
    return
  }
  microphone = stream
  const context = (audioContext = new AudioContext({ sampleRate: rate }))
  await context.audioWorklet.addModule(new URL('./audio-worklet.js', import.meta.url))
  if (run !== deviceRun) return
  const source = context.createMediaStreamSource(stream)
  const processor = new AudioWorkletNode(context, 'microphone', { numberOfOutputs: 1, channelCount: 1 })
  const silent = context.createGain()
  silent.gain.value = 0
  processor.port.onmessage = ({ data }) => {
    if (run === deviceRun) window.sky.audio(data)
  }
  stream.getAudioTracks()[0].onended = () => window.sky.call('mic', false)
  source.connect(processor).connect(silent).connect(context.destination)
  await context.resume()
  return true
}
