import { parentPort, workerData } from 'node:worker_threads'
import { Speech } from './speech.mjs'

const speech = new Speech(workerData.path, (text, final) => parentPort.postMessage({ text, final }))
parentPort.on('message', (data) => {
  if (data === 'reset') speech.reset()
  else speech.push(data)
})
parentPort.postMessage({ ready: true })
