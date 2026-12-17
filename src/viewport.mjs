// >>> rust-anything: viewport-rs-napi is on. `rust-anything disable ../rust/viewport-rs-napi` removes this block.
// @ts-ignore
const __rustAnything_viewport_rs_napi = ((p) => p && p.env.RUST_ANYTHING_MODE !== 'old' && p.env.RUST_ANYTHING_UNIT_VIEWPORT_RS_NAPI !== 'original' && (() => { try { const m = p.getBuiltinModule('node:module'); const at = p.getBuiltinModule('node:path').join(import.meta.dirname, "../rust/viewport-rs-napi/index.cjs"); return m.createRequire(at)(at) } catch (e) { if (p.env.RUST_ANYTHING_MODE === 'new') throw e } })())(globalThis.process)
// @ts-ignore
if (__rustAnything_viewport_rs_napi) { viewport = __rustAnything_viewport_rs_napi.viewport; frameLayout = __rustAnything_viewport_rs_napi.frameLayout }
// <<< rust-anything: viewport-rs-napi
// Display coordinates use Electron DIPs. Screenshots may have a different pixel density.
export function viewport(bounds, selection) {
  if (selection == null) return { ...bounds }
  if (typeof selection !== 'object' || Array.isArray(selection)) throw Error('请重新框选屏幕区域')
  const { x, y, width, height } = selection
  if (
    ![x, y, width, height].every(Number.isSafeInteger) ||
    x < 0 ||
    y < 0 ||
    width < 120 ||
    height < 80 ||
    x + width > bounds.width ||
    y + height > bounds.height
  )
    throw Error('请重新框选屏幕区域')
  return { x: bounds.x + x, y: bounds.y + y, width, height }
}

export function frameLayout({ display, region, panel }, videoWidth, videoHeight) {
  const rect = viewport(display, region)
  if (!(
    display?.width > 0 &&
    display?.height > 0 &&
    Number.isFinite(videoWidth) &&
    Number.isFinite(videoHeight)
  ))
    throw Error('屏幕比例已改变，请重新选取区域')
  const sx = videoWidth / display.width
  const sy = videoHeight / display.height
  if (!(sx > 0 && sy > 0 && Math.abs(sx / sy - 1) < 0.01)) throw Error('屏幕比例已改变，请重新选取区域')
  // Round the capture inward. Never sample an extra row outside the selection.
  const x = Math.ceil((rect.x - display.x) * sx)
  const y = Math.ceil((rect.y - display.y) * sy)
  const w = Math.floor((rect.x + rect.width - display.x) * sx) - x
  const h = Math.floor((rect.y + rect.height - display.y) * sy) - y
  const scale = Math.min(1440 / w, 960 / h, 1)
  const width = Math.round(w * scale)
  const height = Math.round(h * scale)
  if (!width || !height) throw Error('无效的屏幕尺寸')
  const mask = [
    Math.floor(((panel.x - display.x) * sx - x) * scale) - 4,
    Math.floor(((panel.y - display.y) * sy - y) * scale) - 4,
    Math.ceil(panel.width * sx * scale) + 8,
    Math.ceil(panel.height * sy * scale) + 8,
  ]
  return { source: [x, y, w, h], width, height, mask }
}
