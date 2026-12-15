import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from 'node:path'
import { build } from 'esbuild'
import { manifest, root, stageApp } from '../tools/stage-app.mjs'

test('the desktop package includes all local imports of the app and speech worker', async () => {
  const files = new Set(stageApp(process.platform + '-' + process.arch))
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: [manifest.main, 'desktop/speech-worker.mjs'],
    platform: 'node',
    format: 'esm',
    packages: 'external',
    bundle: true,
    metafile: true,
    write: false,
    outdir: 'out/check-imports',
  })
  for (const path of Object.keys(metafile.inputs))
    assert.ok(files.has(normalize(path)), 'Missing from desktop package: ' + path)
})
