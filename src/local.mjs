// Deterministic commands for offline use. No eval, OS shell or arbitrary key codes.
import { action } from './actions.mjs'

const point = /(\d{1,4})\s*[,， ]\s*(\d{1,4})/g
const themes = [
  ['dusk', /日落|夕阳|橙|晚霞|黄昏|sunset|dusk|orange/i],
  ['sea', /海蓝|天空|蓝色|蓝天|清晨|blue|ocean|sea/i],
  ['forest', /松林|森林|绿色|松绿|绿意|forest|green/i],
]

const shortcuts = [
  [/^(?:new tab|open a new tab|新建标签页)$/i, 'primary+t'],
  [/^(?:next tab|下一个标签页)$/i, 'primary+tab'],
  [/^(?:previous tab|上一个标签页)$/i, 'primary+shift+tab'],
  [/^(?:reopen (?:closed )?tab|恢复标签页)$/i, 'primary+shift+t'],
  [/^(?:bold(?: the selection)?|加粗)$/i, 'primary+b'],
  [/^(?:italic|斜体)$/i, 'primary+i'],
  [/^(?:underline|下划线)$/i, 'primary+u'],
  [/^(?:select all|全选)$/i, 'primary+a'],
  [/^(?:undo|撤销)$/i, 'primary+z'],
  [/^(?:redo|重做)$/i, 'primary+shift+z'],
  [/^(?:find|查找)$/i, 'primary+f'],
  [/^(?:scroll to (?:the )?top|回到顶部)$/i, 'home'],
  [/^(?:scroll to (?:the )?bottom|滚到底部)$/i, 'end'],
  [/^(?:page up|上一页)$/i, 'pageup'],
  [/^(?:page down|下一页)$/i, 'pagedown'],
]
function unquote(value) {
  return value
    .replace(/^"([^"]*)"$/, '$1')
    .replace(/^“([^”]*)”$/, '$1')
    .replace(/^「([^」]*)」$/, '$1')
}
function single(text, anchors) {
  const s = text.trim().replace(/[。！!]+$/, '')
  const shortcut = shortcuts.find(([pattern]) => pattern.test(s))
  if (shortcut) return [{ name: 'key', key: shortcut[1] }]
  const points = [...s.matchAll(point)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }))
  const [p, end] = points
  const color = /红|red/i.test(s)
    ? 'red'
    : /绿|green/i.test(s)
      ? 'green'
      : /黄|橙|amber/i.test(s)
        ? 'amber'
        : /白|white/i.test(s)
          ? 'white'
          : /黑|black/i.test(s)
            ? 'black'
            : 'blue'
  if (/^(清除标注|清空标注|clear(?: marks)?)$/i.test(s)) return [{ name: 'clear' }]
  if (/^(输入|type )/i.test(s))
    return [{ name: 'type', text: unquote(text.trim().replace(/^(输入|type )\s*/i, '')) }]
  if (/^(按下|按|key |press )/i.test(s)) {
    const key = s
      .replace(/^(按下|按|key |press )\s*/i, '')
      .toLowerCase()
      .replace(/^(cmd|ctrl|command)\+/, 'primary+')
    return [{ name: 'key', key: { 回车: 'enter', 空格: 'space', 退格: 'backspace' }[key] || key }]
  }
  if (/^(滚动|向[上下]滚|scroll)/i.test(s)) {
    const mag = Number(s.match(/\d+/)?.[0] ?? 380)
    return [{ name: 'scroll', dy: /上|up|-/i.test(s) ? -mag : mag }]
  }
  if (/^(等待|wait)/i.test(s)) return [{ name: 'wait', ms: Number(s.match(/\d+/)?.[0] ?? 600) }]
  if (!anchors && (!p || /["“「]/.test(s))) {
    const found = s.match(
      /^(click |double[ -]?click |right[ -]?click |circle |mark |highlight |point to |圈出|标注|点击|单击|双击|右击)\s*(.+)$/i,
    )
    if (found) {
      const label = unquote(found[2].trim())
      if (!label || label.length > 90) throw Error('请提供简短的控件文字')
      const gesture = /^double|双击/i.test(found[1])
        ? 'doubleClick'
        : /^right|右击/i.test(found[1])
          ? 'rightClick'
          : /click|点击|单击/i.test(found[1])
            ? 'click'
            : 'mark'
      return [{ name: 'locate', gesture, label }]
    }
    if (/^(label |标签)/i.test(s))
      return [
        { name: 'mark', x: 500, y: 500, shape: 'label', label: s.replace(/^(label |标签)\s*/i, ''), color },
      ]
  }
  if (p && end && (/^(拖|drag)/i.test(s) || /^(?:画|用|draw\b)?[^0-9]*?(?:箭头|arrow)/i.test(s))) {
    return [{ name: /^(拖|drag)/i.test(s) ? 'drag' : 'arrow', ...p, x2: end.x, y2: end.y, color }]
  }
  if (p && /^(点|双击|右击|移|click|double|right|move)/i.test(s)) {
    const name = /^移|^move/i.test(s)
      ? 'move'
      : /^双|^double/i.test(s)
        ? 'doubleClick'
        : /^右|^right/i.test(s)
          ? 'rightClick'
          : 'click'
    return [{ name, ...p }]
  }
  const mark = /圈|标注|标出|指出|哪里|怎么|circle|highlight|mark|where|show me/i.test(s)
  if (mark && p) {
    return [
      {
        name: 'mark',
        ...p,
        color,
        label: s.replace(/^.*?\d{1,4}\s*[,， ]\s*\d{1,4}/, '').trim() || undefined,
      },
    ]
  }
  if (anchors) {
    const theme = !p && themes.find(([, re]) => re.test(s))?.[0]
    const target = /标题|title/i.test(s)
      ? 'title'
      : /还原|重置|reset/i.test(s)
        ? 'reset'
        : /星|收藏|favorite|star/i.test(s)
          ? 'star'
          : theme || (/颜色|主题|色板|colour|color/i.test(s) ? 'swatches' : null)
    const pos = anchors[target]
    if (pos && mark)
      return [
        {
          name: 'mark',
          ...pos,
          color,
          label:
            {
              title: '在这里修改标题',
              swatches: '在这里切换配色',
              star: '点这里收藏',
              reset: '恢复初始画面',
            }[target] ?? '试试这个配色',
        },
      ]
    if (pos && target === 'title') {
      const value = s
        .match(/(?:改成|改为|设置为|换成|写上|叫做|title\s+(?:to\s+)?)(.+)$/i)?.[1]
        ?.trim()
        .replace(/^[“「"]|[”」"]$/g, '')
      if (value)
        return [
          { name: 'click', ...pos },
          { name: 'key', key: 'primary+a' },
          { name: 'type', text: value },
        ]
    }
    if (pos && target !== 'swatches') return [{ name: 'click', ...pos }]
  }
  throw Error(
    anchors
      ? '本地模式支持换配色、改标题、收藏和标注。试试下方示例。'
      : '试试「圈出 500,500 中心」「点击 250,400」或「向下滚动」。自然语言需要视觉模型。',
  )
}

export function planLocal(text, anchors) {
  // Leave separators in quoted field values intact.
  const parts = []
  let start = 0
  for (const match of text.matchAll(/"[^"]*"|“[^”]*”|「[^」]*」|\s*[;；]\s*|，?然后|,?\s+then\s+/gi)) {
    if (/^["“「]/.test(match[0])) continue
    parts.push(text.slice(start, match.index))
    start = match.index + match[0].length
  }
  parts.push(text.slice(start))
  const plan = parts
    .filter((s) => s.trim())
    .flatMap((s) => single(s, anchors))
    .map((a) => (a.name === 'locate' ? a : action(a)))
  if (!plan.length || plan.length > 16) throw Error('本地指令需包含 1 到 16 个动作')
  return [...plan, { name: 'done', text: '已完成' }]
}
