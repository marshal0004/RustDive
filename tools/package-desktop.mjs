// Build on a clean Linux x64 npm ci installation with Electron already installed.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'linux' || process.arch !== 'x64') throw Error('Build on Linux x64')
const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const json = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'))
const { name, productName, version, type, main, devDependencies } = json('package.json')
const lock = json('package-lock.json').packages
const dist = 'node_modules/electron/dist'
const runtime = readFileSync(join(root, dist, 'version'), 'utf8')
  .trim()
  .replace(/^v/, '')
if (runtime !== devDependencies.electron || runtime !== lock['node_modules/electron'].version)
  throw Error('Install the pinned Electron distribution first')

const stem = 'open-skydive-linux-x64'
const stage = mkdtempSync(join(tmpdir(), 'skydive-package-'))
const bundle = join(stage, stem)
const app = join(bundle, 'resources/app')
const out = join(root, 'out')
const archive = stem + '.tar.gz'

function copy(file, destination, executable = false) {
  const source = join(root, file)
  if (realpathSync(source) !== source || !lstatSync(source).isFile()) throw Error('Unexpected file: ' + file)
  mkdirSync(dirname(destination), { recursive: true })
  copyFileSync(source, destination)
  chmodSync(destination, executable ? 0o755 : 0o644)
}

const sources = {
  desktop: [
    'capture.mjs',
    'config.mjs',
    'control.mjs',
    'macos.mjs',
    'main.mjs',
    'ocr.mjs',
    'overlay.cjs',
    'picker.cjs',
    'preload.cjs',
    'realtime.mjs',
    'speech-worker.mjs',
    'speech.mjs',
    'text-model.mjs',
    'vision.mjs',
    'x11.mjs',
  ],
  src: ['actions.mjs', 'activity.mjs', 'local.mjs', 'session.mjs', 'viewport.mjs'],
  ui: [
    'activity.mjs',
    'app.mjs',
    'art.mjs',
    'audio-worklet.js',
    'icons.mjs',
    'index.html',
    'ink.css',
    'ink.mjs',
    'lab.mjs',
    'language.mjs',
    'media.mjs',
    'overlay.html',
    'overlay.mjs',
    'select.html',
    'select.mjs',
    'style.css',
  ],
  tools: ['voice-install.mjs'],
}

function include(directory, match, destination = join(app, directory)) {
  for (const file of readdirSync(join(root, directory))) {
    if (match.test(file)) copy(join(directory, file), join(destination, file))
  }
}

function modules() {
  for (const dependency of [
    'koffi',
    '@koromix/koffi-linux-x64',
    'sherpa-onnx-node',
    'sherpa-onnx-linux-x64',
    'ws',
  ]) {
    const dir = 'node_modules/' + dependency
    const pkg = json(dir + '/package.json')
    if (pkg.name !== dependency || lock[dir]?.dev || pkg.version !== lock[dir]?.version)
      throw Error('Unexpected dependency: ' + dependency)
    include(
      dir,
      /^(?:package\.json|[\w.-]+\.(?:[cm]?js|node|so(?:\.\d+)*)|(?:license|notice|copying)(?:\.[\w-]+)?)$/i,
    )
  }
  include('node_modules/koffi/src/koffi', /^(index|indirect)\.c?js$/)
  include('node_modules/koffi/src/koffi/src', /^static\.c?js$/)
  const native = 'node_modules/@koromix/koffi-linux-x64/linux_x64/koffi.node'
  copy(native, join(app, native))
  include('node_modules/ws/lib', /^[\w-]+\.js$/)
  // These native npm packages declare licenses without shipping their text.
  copy('node_modules/koffi/LICENSE.txt', join(app, 'node_modules/@koromix/koffi-linux-x64/LICENSE.txt'))
  copyFileSync('/usr/share/common-licenses/Apache-2.0', join(bundle, 'LICENSE-sherpa-onnx.txt'))
  copy('docs/licenses/onnxruntime.txt', join(bundle, 'LICENSE-onnxruntime.txt'))
}

function smokeTest() {
  // Resolve from the staged tree, away from the project's own node_modules.
  execFileSync(
    join(bundle, 'open-skydive'),
    [
      '--input-type=module',
      '-e',
      `
    import koffi from 'koffi'
    import WebSocket from 'ws'
    import { createRequire } from 'node:module'
    const { OnlineRecognizer } = createRequire(import.meta.url)('sherpa-onnx-node')
    if (![OnlineRecognizer, WebSocket, koffi.load].every(f => typeof f === 'function'))
      throw Error('Missing runtime dependency')
  `,
    ],
    {
      cwd: app,
      stdio: 'inherit',
      env: {
        PATH: process.env.PATH,
        LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
        ELECTRON_RUN_AS_NODE: '1',
      },
    },
  )
}

async function pack() {
  mkdirSync(out, { recursive: true })
  const temporary = mkdtempSync(join(out, '.pack-'))
  try {
    const path = join(temporary, archive)
    execFileSync(
      'tar',
      [
        '--sort=name',
        '--mtime=@0',
        '--owner=0',
        '--group=0',
        '--numeric-owner',
        '--mode=u+rw,go+r,a+X,go-w,a-s',
        '-czf',
        path,
        '-C',
        stage,
        stem,
      ],
      { env: { PATH: process.env.PATH, LC_ALL: 'C' } },
    )
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    const checksum = hash.digest('hex') + '  ' + archive + '\n'
    writeFileSync(path + '.sha256', checksum)
    for (const suffix of ['', '.sha256']) renameSync(path + suffix, join(out, archive + suffix))
    console.log(checksum.trim())
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

try {
  copy(dist + '/electron', join(bundle, 'open-skydive'), true)
  for (const binary of ['chrome-sandbox', 'chrome_crashpad_handler'])
    copy(dist + '/' + binary, join(bundle, binary), true)
  for (const file of [
    'LICENSE',
    'LICENSES.chromium.html',
    'chrome_100_percent.pak',
    'chrome_200_percent.pak',
    'icudtl.dat',
    'libffmpeg.so',
    'libvk_swiftshader.so',
    'libvulkan.so.1',
    'resources.pak',
    'snapshot_blob.bin',
    'v8_context_snapshot.bin',
    'version',
    'vk_swiftshader_icd.json',
  ])
    copy(dist + '/' + file, join(bundle, file))
  include(dist + '/locales', /^[\w-]+\.pak$/, join(bundle, 'locales'))
  for (const [dir, files] of Object.entries(sources))
    for (const file of files) copy(join(dir, file), join(app, dir, file))
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name, productName, version, type, main }) + '\n')
  writeFileSync(
    join(bundle, 'install-voice'),
    `#!/bin/sh
set -eu
dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
export ELECTRON_RUN_AS_NODE=1
exec "$dir/open-skydive" "$dir/resources/app/tools/voice-install.mjs" "$@"
`,
    { mode: 0o755 },
  )
  modules()
  smokeTest()
  await pack()
} finally {
  rmSync(stage, { recursive: true, force: true })
}
