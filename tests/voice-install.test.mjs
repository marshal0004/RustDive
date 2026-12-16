import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { modelName } from '../desktop/speech.mjs'
import { installVoice, resolveTarCommand } from '../tools/voice-install.mjs'

test('resolveTarCommand selects System32\\tar.exe on Windows when present and falls back safely', () => {
  assert.equal(
    resolveTarCommand({
      platform: 'win32',
      env: { SystemRoot: 'C:\\Windows' },
      exists: (file) => file === 'C:\\Windows\\System32\\tar.exe',
    }),
    'C:\\Windows\\System32\\tar.exe',
  )

  assert.equal(
    resolveTarCommand({
      platform: 'win32',
      env: { windir: 'D:\\Win' },
      exists: (file) => file === 'D:\\Win\\System32\\tar.exe',
    }),
    'D:\\Win\\System32\\tar.exe',
  )

  assert.equal(
    resolveTarCommand({
      platform: 'win32',
      env: { SystemRoot: 'C:\\Windows' },
      exists: () => false,
    }),
    'tar',
  )

  let probed = false
  for (const platform of ['linux', 'darwin']) {
    assert.equal(
      resolveTarCommand({
        platform,
        env: { SystemRoot: 'C:\\Windows' },
        exists: () => {
          probed = true
          return true
        },
      }),
      'tar',
    )
  }
  assert.equal(probed, false)
})

test('installVoice passes windowsHide to curl and tar and uses resolved tar command', async () => {
  const payload = Buffer.from('mock-voice-archive')
  const sha = createHash('sha256').update(payload).digest('hex')

  for (const [platform, expectedTar] of [
    ['win32', 'C:\\Windows\\System32\\tar.exe'],
    ['linux', 'tar'],
  ]) {
    const root = mkdtempSync(join(tmpdir(), 'skydive-voice-test-'))
    try {
      const target = join(root, modelName)
      const calls = []
      const exec = (cmd, args, options) => {
        calls.push({ cmd, args, options })
        if (cmd === 'curl') {
          const outFile = args[args.indexOf('-o') + 1]
          writeFileSync(outFile, payload)
          return
        }
        const dest = args[args.indexOf('-C') + 1]
        const extracted = join(dest, modelName)
        mkdirSync(extracted, { recursive: true })
        writeFileSync(join(extracted, 'tokens.txt'), 'a\n')
        writeFileSync(join(extracted, 'encoder.onnx'), '')
        writeFileSync(join(extracted, 'decoder.onnx'), '')
        writeFileSync(join(extracted, 'joiner.onnx'), '')
      }

      const installed = await installVoice({
        exec,
        platform,
        env: { SystemRoot: 'C:\\Windows' },
        exists: (file) => file === 'C:\\Windows\\System32\\tar.exe',
        home: root,
        target,
        expectedSha256: sha,
        log: () => {},
      })

      assert.equal(installed, true)
      assert.equal(existsSync(join(target, 'tokens.txt')), true)
      assert.equal(calls.length, 2)
      assert.equal(calls[0].cmd, 'curl')
      assert.equal(calls[0].options.windowsHide, true)
      assert.equal(calls[1].cmd, expectedTar)
      assert.equal(calls[1].options.windowsHide, true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
})
