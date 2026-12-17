// Download only on explicit request. Never extract an unverified model.
import { createReadStream, existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { join, resolve, win32 } from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { defaultModel, modelFiles, modelName, modelSha256, voiceHome } from '../desktop/speech.mjs'

function readWindowsEnv(env, name) {
  if (!env || typeof env !== 'object') return undefined
  if (env[name] !== undefined) return env[name]
  const lower = name.toLowerCase()
  const key = Object.keys(env).find((k) => k.toLowerCase() === lower && env[k] !== undefined)
  return key === undefined ? undefined : env[key]
}

export function resolveTarCommand({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  if (platform !== 'win32') return 'tar'
  const systemRoot =
    [readWindowsEnv(env, 'SystemRoot'), readWindowsEnv(env, 'WINDIR')]
      .find((value) => typeof value === 'string' && value.trim())
      ?.trim() || 'C:\\Windows'
  const candidate = win32.join(systemRoot, 'System32', 'tar.exe')
  return exists(candidate) ? candidate : 'tar'
}

export async function installVoice({
  archive,
  exec = execFileSync,
  platform = process.platform,
  env = process.env,
  exists = existsSync,
  home = voiceHome,
  target = defaultModel,
  expectedSha256 = modelSha256,
  checkFiles = modelFiles,
  log = console.log,
} = {}) {
  if (checkFiles(target)) {
    log('本地语音包已就绪', target)
    return false
  }
  mkdirSync(home, { recursive: true })
  const temp = mkdtempSync(join(home, 'download-'))
  try {
    const file = archive ? resolve(archive) : join(temp, 'speech.tar.bz2')
    if (!archive) {
      exec(
        'curl',
        [
          '-fL',
          '--retry',
          '3',
          '--proto',
          '=https',
          '--proto-redir',
          '=https',
          'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/' + modelName + '.tar.bz2',
          '-o',
          file,
        ],
        { stdio: 'inherit', windowsHide: true },
      )
    }
    const hash = createHash('sha256')
    for await (const data of createReadStream(file)) hash.update(data)
    if (hash.digest('hex') !== expectedSha256) throw Error('语音模型校验失败')
    exec(resolveTarCommand({ platform, env, exists }), ['-xjf', file, '-C', temp], { windowsHide: true })
    const dir = join(temp, modelName)
    if (!checkFiles(dir)) throw Error('语音包缺少必要文件')
    renameSync(dir, target)
    log('语音包安装完成', target)
    return true
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

function isMain() {
  if (!process.argv[1]) return false
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
  } catch {
    return false
  }
}

if (isMain()) {
  await installVoice({ archive: process.argv[2] })
}
