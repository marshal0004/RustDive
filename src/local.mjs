// Deterministic commands for offline use. No eval, OS shell or arbitrary key codes.
import { action } from './actions.mjs'

const point = /(\d{1,4})\s*[,， ]\s*(\d{1,4})/g
const themes = [
  ['dusk', /日落|夕阳|橙|晚霞|黄昏|sunset|dusk|orange/i],
  ['sea', /海蓝|天空|蓝色|蓝天|清晨|blue|ocean|sea/i],
  ['forest', /森林|绿色|松绿|绿意|forest|green/i],
]

function single(text, anchors) {
  const s = text.trim().replace(/[。！!]+$/, '')
  const points = [...s.matchAll(point)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }))
  const [p, end] = points
  const color = /红|red/i.test(s)
    ? 'red'
    : /绿|green/i.test(s)
      ? 'green'
      : /黄|橙|amber/i.test(s)
        ? 'amber'
        : 'blue'
  if (/^(清除标注|清空标注|clear(?: marks)?)$/i.test(s)) return [{ name: 'clear' }]
  if (/^(输入|type )/i.test(s)) return [{ name: 'type', text: s.replace(/^(输入|type )\s*/i, '') }]
  if (/^(按下|按|key )/i.test(s)) {
    const key = s
      .replace(/^(按下|按|key )\s*/i, '')
      .toLowerCase()
      .replace(/^(cmd|ctrl|command)\+/, 'primary+')
    return [{ name: 'key', key: { 回车: 'enter', 空格: 'space', 退格: 'backspace' }[key] || key }]
  }
  if (/^(滚动|向[上下]滚|scroll)/i.test(s)) {
    const mag = Number(s.match(/\d+/)?.[0] ?? 380)
    return [{ name: 'scroll', dy: /上|up|-/i.test(s) ? -mag : mag }]
  }
  if (/^(等待|wait)/i.test(s)) return [{ name: 'wait', ms: Number(s.match(/\d+/)?.[0] ?? 600) }]
  if (p && end && /^(拖|drag|箭头|画箭头|arrow)/i.test(s)) {
    return [{ name: /拖|drag/i.test(s) ? 'drag' : 'arrow', ...p, x2: end.x, y2: end.y, color }]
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
    const theme = themes.find(([, re]) => re.test(s))?.[0]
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
  const plan = text
    .split(/(?:\s*[;；]\s*|，?然后|,?\s+then\s+)/i)
    .filter(Boolean)
    .flatMap((s) => single(s, anchors))
    .map(action)
  if (!plan.length || plan.length > 16) throw Error('本地指令需包含 1 到 16 个动作')
  return [...plan, { name: 'done', text: '已完成' }]
}
