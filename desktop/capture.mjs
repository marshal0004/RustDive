import { frameLayout } from '../src/viewport.mjs'

// One-shot capture keeps the pointer out of the OCR input on X11. Only the
// primary display can be selected, even if an OS changes the source order.
export async function snapshot(platform, control, panel, region, signal) {
  const { desktopCapturer, nativeImage, screen } = platform
  const display = control.display
  const startBounds = panel.getBounds()
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: display.size,
    fetchWindowIcons: false,
  })
  signal.throwIfAborted()
  control.assertDisplay()
  const source =
    sources.find((s) => s.display_id === String(display.id)) ??
    (sources.length === 1 && screen.getAllDisplays().length === 1 ? sources[0] : null)
  if (!source || source.thumbnail.isEmpty()) throw Error('无法获取主屏画面，请检查录屏权限')
  const frame = source.thumbnail
  const size = frame.getSize()
  const layout = (bounds) =>
    frameLayout({ display: display.bounds, region, panel: bounds }, size.width, size.height)
  const {
    source: [x, y, w, h],
    width,
    height,
    mask,
  } = layout(startBounds)
  let cropped = frame.crop({ x, y, width: w, height: h })
  if (w !== width || h !== height) cropped = cropped.resize({ width, height, quality: 'good' })
  const pixels = cropped.toBitmap({ scaleFactor: 1 })
  if (pixels.length !== width * height * 4) throw Error('无效的屏幕尺寸')
  for (const [left, top, mw, mh] of [mask, layout(panel.getBounds()).mask]) {
    const start = Math.max(0, left),
      end = Math.min(width, left + mw)
    if (start >= end) continue
    for (let row = Math.max(0, top); row < Math.min(top + mh, height); row++) {
      pixels.fill(Buffer.from([239, 233, 228, 255]), (row * width + start) * 4, (row * width + end) * 4)
    }
  }
  const scoped = nativeImage.createFromBitmap(pixels, { width, height })
  return 'data:image/jpeg;base64,' + scoped.toJPEG(90).toString('base64')
}
