import { action } from './actions.mjs'
import { planLocal } from './local.mjs'

// Exact, one-step requests only. The broad offline grammar must not swallow
// conditions or negate a user's model request ("scroll down if ...").
const shortcuts =
  /^(?:new tab|open a new tab|新建标签页|next tab|下一个标签页|previous tab|上一个标签页|reopen closed tab|恢复标签页|select all|全选|undo|撤销|redo|重做|page (up|down)|上一页|下一页|scroll to (the )?(top|bottom)|回到顶部|滚到底部|clear marks|清除标注|清空标注)$/i
// Keep out-of-range values on the validation path, away from model fallback.
const scroll = /^(?:scroll (up|down)|向(上|下)滚动)(?:\s*(-?\d+)(?:\s*(?:px|pixels?|像素))?)?$/i
const point = /^(click|move|mark|circle|点击|移动|标注|圈出)\s*(-?\d+)\s*[,，]\s*(-?\d+)$/i
const more = /^(?:a (?:little|bit) more|scroll a little more|再多一点|再滚一点|再滚动一点)$/i
const quotedLabel = /^(click |circle |mark |点击|圈出|标注)\s*("[^"\n]*"|“[^”\n]*”|「[^」\n]*」)$/i

export function quickPlan(text, cfg, previous, now = performance.now()) {
  if (!cfg.desktop || cfg.mode === 'live') return null
  const s = text.trim().replace(/[。.!！]$/, '')
  const done = { name: 'done', text: '已完成' }
  const one = (a) => [action(a), done]
  if (more.test(s)) {
    if (cfg.quick !== false && previous && now >= previous.time && now - previous.time < 15000)
      return one({ name: 'scroll', dy: previous.direction * 200 })
    // The offline grammar would otherwise interpret "scroll a little more" as down.
    if (cfg.mode === 'local') throw Error('请指定向上或向下滚动')
    return null
  }
  if (cfg.quick === false) return null
  const dir = scroll.exec(s)
  if (dir) {
    const amount = Number(dir[3] ?? 380)
    if (amount < 0) throw Error('滚动距离不能为负数')
    return one({ name: 'scroll', dy: /^(up|上)$/i.test(dir[1] ?? dir[2]) ? -amount : amount })
  }
  const dest = point.exec(s)
  if (dest) {
    const name = /^(click|点击)$/i.test(dest[1]) ? 'click' : /^(move|移动)$/i.test(dest[1]) ? 'move' : 'mark'
    return one({ name, x: Number(dest[2]), y: Number(dest[3]) })
  }
  if (shortcuts.test(s)) return planLocal(s)
  // Only explicit quoted labels on a configured OCR route can avoid the model.
  // An ambiguous label stops locally instead of falling back to coordinates.
  const target = cfg.localOcr && quotedLabel.exec(s)
  if (target) {
    // Strip one layer only. Quotes or separators inside the label are literal.
    const label = target[2].slice(1, -1).trim()
    if (!label || label.length > 90) throw Error('请提供简短的控件文字')
    const gesture = /^(click |点击)$/i.test(target[1]) ? 'click' : 'mark'
    return [{ name: 'locate', gesture, label }, done]
  }
  return null
}
