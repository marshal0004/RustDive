import { execFile } from 'node:child_process'

// Local OCR reduces a frame to labeled boxes. Nothing from the child process
// is persisted, and the model cannot supply a command or a file path.
export function readBoxes(tsv) {
  let width = 0,
    height = 0
  const groups = new Map()
  for (const row of tsv.split('\n')) {
    const fields = row.split('\t')
    const [level, , block, para, line, , x, y, w, h, confidence] = fields.slice(0, 11).map(Number)
    if (level === 1) {
      width = w
      height = h
    }
    if (level !== 5 || confidence < 45 || !fields[11]?.trim() || w <= 0 || h <= 0) continue
    const id = [block, para, line].join('/')
    const words = groups.get(id) ?? []
    words.push({ text: fields[11].trim(), x, y, w, h })
    groups.set(id, words)
  }
  if (!(width > 0 && height > 0)) throw Error('OCR did not return image dimensions')
  function box(words) {
    const left = Math.min(...words.map((o) => o.x)),
      top = Math.min(...words.map((o) => o.y))
    const right = Math.max(...words.map((o) => o.x + o.w)),
      bottom = Math.max(...words.map((o) => o.y + o.h))
    return {
      text: words
        .map((o) => o.text)
        .join(' ')
        .slice(0, 128),
      x: Math.round(((left + right) * 500) / width),
      y: Math.round(((top + bottom) * 500) / height),
      width: Math.round(((right - left) * 1000) / width),
      height: Math.round(((bottom - top) * 1000) / height),
    }
  }
  const boxes = []
  for (const words of groups.values()) {
    let run = []
    for (const word of words) {
      const prev = run.at(-1)
      if (prev && word.x - prev.x - prev.w > Math.max(18, prev.h * 1.8)) {
        boxes.push(box(run))
        run = []
      }
      run.push(word)
    }
    if (run.length) boxes.push(box(run))
  }
  return boxes.slice(0, 160)
}

export function recognize(image, signal, language = 'eng') {
  signal.throwIfAborted()
  if (!/^[a-zA-Z0-9_+]{2,60}$/.test(language)) throw Error('Invalid OCR language')
  return new Promise((resolve, reject) => {
    const child = execFile(
      'tesseract',
      ['stdin', 'stdout', '-l', language, '--psm', '3', 'tsv'],
      {
        signal,
        timeout: 6500,
        maxBuffer: 2 * 1024 * 1024,
        env: {
          PATH: process.env.PATH,
          LANG: 'C.UTF-8',
          OMP_THREAD_LIMIT: '1',
          LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
          TESSDATA_PREFIX: process.env.TESSDATA_PREFIX,
        },
      },
      (err, out) => {
        if (err)
          return reject(Error('Local OCR unavailable. Install Tesseract and the configured language pack.'))
        try {
          resolve(readBoxes(out))
        } catch (e) {
          reject(e)
        }
      },
    )
    child.stdin.on('error', () => {})
    child.stdin.end(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'))
  })
}
