import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  statSync,
  mkdirSync,
  symlinkSync,
  readdirSync,
} from 'node:fs'
import { tmpdir, devNull } from 'node:os'
import { join } from 'node:path'
import { loadConfig, modelMenu } from '../desktop/config.mjs'
import { createSetup } from '../desktop/setup.mjs'

const base = loadConfig(devNull, {
  BASE_URL: 'https://old.invalid',
  AUTH_TOKEN: 'old-proxy',
  OPENAI_API_KEY: 'old-direct',
  SKYDIVE_ASR_DIR: 'existing-voice',
  SKYDIVE_OCR_LANG: 'eng+chi_sim',
})
const proxy = {
  provider: 'proxy',
  baseUrl: 'https://new.invalid/private/v1/',
  token: 'new-secret',
  model: 'deepseek-v4.1-flash',
  alternate: 'vendor/vision-1:latest',
  persist: true,
}
const direct = { provider: 'openai', model: 'gpt-5-mini', token: 'direct-secret', persist: false }

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'skydive-settings-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'connection.json')
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    // Reversible test double only. The application uses Electron safeStorage.
    encryptString: (s) => Buffer.from(s).reverse(),
    decryptString: (b) => Buffer.from(b).reverse().toString(),
  }
  const start = (options = {}) => createSetup({ base, safeStorage, directory, platform: 'linux', ...options })
  return { directory, file, safeStorage, start }
}

test('switching credentials rebuilds provider settings and never returns a key over IPC', (t) => {
  const { start, file, directory } = fixture(t)
  writeFileSync(join(directory, '.env'), 'AUTH_TOKEN=sentinel')
  const c = start()
  assert.equal(c.config, base)
  assert.deepEqual(c.status(), { source: 'default', canPersist: true, unreadable: false })
  const saved = c.save({ ...proxy, OPENAI_API_KEY: 'ignored' })
  assert.deepEqual(saved, { source: 'saved', canPersist: true, unreadable: false })
  assert.equal(c.config.responses.href, 'https://new.invalid/private/v1/responses')
  assert.equal(c.config.token, proxy.token)
  assert.equal(c.config.realtimeKey, undefined)
  assert.equal(c.config.alternate.model, proxy.alternate)
  assert.equal(c.config.voicePath, base.voicePath)
  assert.equal(c.config.ocrLang, base.ocrLang)
  assert.doesNotMatch(JSON.stringify([saved, c, modelMenu(c.config)]), /secret|old-direct|old-proxy/)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /secret|new\.invalid|deepseek/)
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  const reopened = start()
  assert.equal(reopened.status().source, 'saved')
  assert.equal(reopened.config.token, proxy.token)
  assert.equal(reopened.config.responses.href, c.config.responses.href)
  assert.equal(reopened.config.realtimeKey, undefined)
  assert.equal(reopened.save({ ...direct, baseUrl: proxy.baseUrl }).source, 'session')
  assert.equal(reopened.config.responses.origin, 'https://api.openai.com')
  assert.equal(reopened.config.token, direct.token)
  assert.equal(reopened.config.realtimeKey, direct.token)
  assert.equal(reopened.config.alternate, null)
  assert.equal(existsSync(file), false)
  assert.equal(start().config, base)
  reopened.save(proxy)
  assert.equal(reopened.clear().source, 'default')
  assert.equal(reopened.config, base)
  assert.equal(existsSync(file), false)
  assert.equal(readFileSync(join(directory, '.env'), 'utf8'), 'AUTH_TOKEN=sentinel')
})

test('invalid replacement cannot borrow prior credentials or alter a saved connection', (t) => {
  const { start, file } = fixture(t)
  const c = start()
  c.save(proxy)
  const active = c.config
  const record = readFileSync(file, 'utf8')
  for (const input of [
    null,
    {},
    { ...proxy, provider: 'other' },
    { ...direct, token: undefined },
    { ...proxy, token: '  ' },
    { ...proxy, token: 'foo\r\nbar' },
    { ...proxy, model: '' },
    { ...proxy, model: 'bad id' },
    { ...proxy, alternate: 123 },
    { ...proxy, alternate: 'a\nb' },
    { ...proxy, model: 'a'.repeat(161) },
  ]) {
    assert.throws(() => c.save(input))
  }
  for (const baseUrl of [
    '',
    'http://example.org',
    'http://localhost.example.org',
    'ftp://localhost',
    'https://bad.invalid?a=secret',
    'https://user:secret@bad.invalid',
    'https://bad.invalid/#secret',
    'https://local host',
    'http://127.0.0.1@outside.invalid',
    'http://[::2]',
    'https://a:99999',
    'bad',
  ]) {
    assert.throws(() => c.save({ ...proxy, baseUrl, persist: false }), /HTTPS base URL/)
  }
  assert.equal(c.config, active)
  assert.equal(readFileSync(file, 'utf8'), record)
  for (const baseUrl of [
    'http://localhost:3000',
    'http://[::1]/v1',
    'http://127.0.0.1/path',
    'https://api.example.org',
  ]) {
    c.save({ ...proxy, baseUrl, persist: false })
    assert.equal(c.config.responses.origin, new URL(baseUrl).origin)
  }
})

test('unavailable or plaintext Linux stores never persist keys or try to recover them', (t) => {
  const { start, file, safeStorage } = fixture(t)
  for (const backend of ['basic_text', 'unknown', null]) {
    safeStorage.getSelectedStorageBackend = () => backend
    const c = start()
    assert.equal(c.status().canPersist, false)
    assert.throws(() => c.save(proxy), /unavailable/)
    assert.equal(c.config, base)
    assert.equal(c.save(direct).source, 'session')
    assert.equal(existsSync(file), false)
  }
  const mac = start({ platform: 'darwin' })
  assert.equal(mac.save(proxy).source, 'saved')
  let decrypts = 0
  safeStorage.decryptString = () => decrypts++
  assert.deepEqual(start().status(), { source: 'default', canPersist: false, unreadable: true })
  assert.equal(decrypts, 0)
  safeStorage.isEncryptionAvailable = () => {
    throw Error('system failure')
  }
  const unavailable = start({ platform: 'win32' })
  assert.equal(unavailable.config, base)
  assert.equal(unavailable.status().canPersist, false)
  assert.equal(unavailable.clear().unreadable, false)
  assert.equal(existsSync(file), false)
})

test('malformed records and backend failures leave defaults available without exposing diagnostic text', (t) => {
  const { start, file, directory, safeStorage } = fixture(t)
  for (const raw of ['{', '{}', 'x'.repeat(65537), '{"version":1,"encrypted":"not base64"}']) {
    writeFileSync(file, raw)
    const c = start()
    assert.equal(c.config, base)
    assert.equal(c.status().unreadable, true)
    assert.equal(readFileSync(file, 'utf8'), raw)
  }
  const c = start()
  c.save(proxy)
  const original = readFileSync(file, 'utf8')
  const decrypt = safeStorage.decryptString
  safeStorage.decryptString = (bytes) => decrypt(bytes).replace('new.invalid', 'alt.invalid')
  assert.equal(start().config, base)
  assert.equal(start().status().unreadable, true)
  safeStorage.decryptString = () => {
    throw Error(proxy.token)
  }
  assert.equal(start().config, base)
  safeStorage.encryptString = () => {
    throw Error(proxy.token)
  }
  assert.throws(() => c.save({ ...direct, persist: true }), {
    message: 'Could not update the saved connection.',
  })
  assert.equal(c.config.token, proxy.token)
  assert.equal(readFileSync(file, 'utf8'), original)
  assert.deepEqual(readdirSync(directory), ['connection.json'])
})

test('a failed write or removal cannot replace the active config or erase a directory', (t) => {
  const { start, file, directory } = fixture(t)
  const c = start()
  c.save(direct)
  mkdirSync(file)
  assert.throws(() => c.save(proxy), /Could not update/)
  assert.throws(() => c.clear(), /Could not update/)
  assert.equal(c.config.token, direct.token)
  assert.equal(statSync(file).isDirectory(), true)
  assert.deepEqual(readdirSync(directory), ['connection.json'])
})

test('settings do not follow a symlink to another file', { skip: process.platform === 'win32' }, (t) => {
  const { start, file, directory } = fixture(t)
  const target = join(directory, '.env')
  writeFileSync(target, 'personal config')
  symlinkSync(target, file)
  const c = start()
  assert.equal(c.status().unreadable, true)
  c.save(proxy)
  assert.equal(readFileSync(target, 'utf8'), 'personal config')
  assert.equal(start().config.token, proxy.token)
})

test('Mac launch, boot and session-only use never probe Keychain, even with a saved record', (t) => {
  const { start, safeStorage } = fixture(t)
  let probes = 0
  safeStorage.isEncryptionAvailable = () => {
    probes++
    return true
  }
  const begin = () => start({ platform: 'darwin' })
  const first = begin()
  assert.equal(first.status().source, 'default')
  first.save(direct)
  assert.equal(probes, 0)
  first.save(proxy)
  assert.equal(probes, 1)
  const next = begin()
  assert.equal(next.status().source, 'locked')
  assert.equal(next.config, base)
  assert.equal(probes, 1)
  safeStorage.isEncryptionAvailable = () => {
    probes++
    return false
  }
  assert.throws(() => next.unlock(), /unavailable/)
  assert.equal(next.status().source, 'locked')
  assert.equal(next.config, base)
  safeStorage.isEncryptionAvailable = () => {
    probes++
    return true
  }
  assert.equal(next.unlock().source, 'saved')
  assert.equal(next.config.token, proxy.token)
  assert.equal(probes, 3)
  begin().clear()
  assert.equal(probes, 3)
})

test('native model choices stay separate from the OCR proxy and from each other across restart', (t) => {
  const { start } = fixture(t)
  const baseline = loadConfig(devNull, {
    GEMINI_API_KEY: 'google-key',
    DEEPSEEK_API_KEY: 'deep-key',
    BASE_URL: 'https://provider.invalid',
    AUTH_TOKEN: 'proxy-key',
  })
  const c = start({ base: baseline })
  const menu = modelMenu(c.config)
  assert.equal(menu.gemini.model, 'gemini-4-live')
  assert.equal(menu.deepseek.endpoint, 'https://api.deepseek.com')
  assert.equal(menu.textOnly, true)
  assert.doesNotMatch(JSON.stringify(menu), /-key/)
  for (const provider of ['deepseek', 'gemini']) {
    c.save({ provider, token: 'new-key', baseUrl: 'https://other.invalid', model: 'other', persist: true })
    const again = start({ base: baseline })
    assert.equal(again.config.token, undefined)
    assert.equal(again.config.realtimeKey, undefined)
    assert.equal(again.config.geminiKey, provider === 'gemini' ? 'new-key' : undefined)
    assert.equal(again.config.deepseekKey, provider === 'deepseek' ? 'new-key' : undefined)
    assert.doesNotMatch(JSON.stringify(modelMenu(again.config)), /key|other.invalid/)
    again.clear()
    assert.equal(again.config, baseline)
  }
})
