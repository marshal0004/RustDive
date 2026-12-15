import koffi from 'koffi'
import { delay } from '../src/actions.mjs'

const codes = {
  a: 0,
  s: 1,
  f: 3,
  z: 6,
  c: 8,
  b: 11,
  t: 17,
  i: 34,
  u: 32,
  l: 37,
  n: 45,
  enter: 36,
  tab: 48,
  space: 49,
  backspace: 51,
  escape: 53,
  home: 115,
  pageup: 116,
  delete: 117,
  end: 119,
  pagedown: 121,
  left: 123,
  right: 124,
  down: 125,
  up: 126,
}

// Use private synthetic events at the session tap. The HID activity poll sees
// only input presence, pointer position and Esc. No persistent global key hook.
export function openMac({ systemPreferences, screen }) {
  if (!systemPreferences.isTrustedAccessibilityClient(true)) {
    throw Error('请在“隐私与安全性 → 辅助功能”中授权当前应用，然后重试')
  }
  const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
  const objc = koffi.load('/usr/lib/libobjc.A.dylib')
  const point = koffi.struct({ x: 'double', y: 'double' })
  const release = cf.func('void CFRelease(void *)')
  const source = cg.func('void *CGEventSourceCreate(int)')(-1)
  if (!source) throw Error('无法创建控制事件源')
  const mouse = cg.func('CGEventCreateMouseEvent', 'void *', ['void *', 'uint32_t', point, 'uint32_t'])
  const keyboard = cg.func('void *CGEventCreateKeyboardEvent(void *, uint16_t, bool)')
  const unicode = cg.func('void CGEventKeyboardSetUnicodeString(void *, size_t, const void *)')
  const setFlags = cg.func('void CGEventSetFlags(void *, uint64_t)')
  const setValue = cg.func('void CGEventSetIntegerValueField(void *, uint32_t, int64_t)')
  const wheel = cg.func(
    'void *CGEventCreateScrollWheelEvent2(void *, uint32_t, uint32_t, int32_t, int32_t, int32_t)',
  )
  const post = cg.func('void CGEventPost(uint32_t, void *)')
  const pressed = cg.func('bool CGEventSourceKeyState(int, uint16_t)')
  const held = cg.func('bool CGEventSourceButtonState(int, uint32_t)')
  const counter = cg.func('uint32_t CGEventSourceCounterForEventType(int, uint32_t)')
  const cls = objc.func('void *objc_getClass(const char *)')
  const sel = objc.func('void *sel_registerName(const char *)')
  const object = objc.func('objc_msgSend', 'void *', ['void *', 'void *'])
  const pid = objc.func('objc_msgSend', 'int', ['void *', 'void *'])
  const lookup = objc.func('objc_msgSend', 'void *', ['void *', 'void *', 'int'])
  const activate = objc.func('objc_msgSend', 'bool', ['void *', 'void *', 'unsigned long'])
  const workspace = object(cls('NSWorkspace'), sel('sharedWorkspace'))
  let keys = counter(1, 10)
  function emit(event, configure) {
    if (!event) throw Error('无法生成系统事件')
    try {
      configure?.(event)
      post(1, event)
    } finally {
      release(event)
    }
  }
  return {
    close: () => release(source),
    foreground() {
      const current = object(workspace, sel('frontmostApplication'))
      const id = current && pid(current, sel('processIdentifier'))
      return id && id !== process.pid ? id : null
    },
    activate(id) {
      const target = lookup(cls('NSRunningApplication'), sel('runningApplicationWithProcessIdentifier:'), id)
      if (target) activate(target, sel('activateWithOptions:'), 2)
    },
    sample() {
      const n = counter(1, 10)
      const typing = n !== keys
      keys = n
      return {
        ...screen.getCursorScreenPoint(),
        esc: pressed(1, 53),
        typing,
        buttons: Number(held(1, 0)) | (Number(held(1, 1)) << 2),
      }
    },
    move(pos, dragging) {
      emit(mouse(source, dragging ? 6 : 5, pos, 0))
    },
    button(which, down, pos, count = 1) {
      const right = which === 'right'
      emit(mouse(source, (right ? 3 : 1) + (down ? 0 : 1), pos, right ? 1 : 0), (e) => setValue(e, 1, count))
    },
    wheel(dy) {
      emit(wheel(source, 0, 1, -dy, 0, 0))
    },
    key(name) {
      const code = codes[name.split('+').at(-1)]
      if (code == null) throw Error('不支持的 Mac 按键')
      const flags = (name.includes('primary+') ? 1 << 20 : 0) | (name.includes('shift+') ? 1 << 17 : 0)
      for (const down of [true, false]) emit(keyboard(source, code, down), (e) => setFlags(e, flags))
    },
    async type(text, signal) {
      // Chunk on Unicode code points, never between surrogate pairs.
      const chars = Array.from(text)
      while (chars.length) {
        signal.throwIfAborted()
        const chunk = chars.splice(0, 10).join('')
        const utf16 = Buffer.from(chunk, 'utf16le')
        for (const down of [true, false])
          emit(keyboard(source, 0, down), (e) => unicode(e, chunk.length, utf16))
        if (chars.length) await delay(18, signal)
      }
    },
  }
}
