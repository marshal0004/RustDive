import { en, t, localize } from './language.mjs'
import { defaults, Session } from '../src/session.mjs'
import { icons } from './icons.mjs'
import { anchors, bounds, perform, setupLab, cancelLab } from './lab.mjs'
import { openMic, endMic, endCapture, getFrame } from './media.mjs'

const $ = (id) => document.getElementById(id)
const field = $('prompt')
const native = window.sky
let caps = {},
  cfg = { ...defaults },
  phase = 'idle',
  reviewId,
  settingsOpen = false
let acting,
  micOn = false,
  liveReady = false,
  hideTimer
const local = native
  ? null
  : new Session(
      {
        anchors,
        perform,
        cancel: cancelLab,
        exit: () => {
          endListening()
          $('ink').replaceChildren()
          field.blur()
        },
      },
      render,
    )

async function call(op, data) {
  if (native) {
    const result = await native.call(op, data)
    if (result?.error) throw Error(result.error)
    return result
  }
  switch (op) {
    case 'submit':
      return local.submit(data)
    case 'pause':
      local.takeOver()
      break
    case 'resume':
      return local.resume()
    case 'reset':
      local.forget()
      break
    case 'stop':
      local.stop()
      $('ink').replaceChildren()
      break
    case 'configure':
      local.forget()
      local.config = { ...data, desktop: false, mode: 'local' }
      configure(local.config)
      break
  }
}

function refresh() {
  const active = ['running', 'thinking', 'paused', 'review'].includes(phase)
  $('stop').hidden = !active
  $('submit').hidden = active && !field.value.trim()
  $('submit').disabled = !field.value.trim() || (cfg.mode === 'live' && !liveReady)
  $('mic').setAttribute('aria-pressed', String(micOn))
  $('mic').title = t(micOn ? '断开语音' : '开始说话')
  $('mic').querySelector('i').hidden = micOn
  $('mic').querySelector('.wave').hidden = !micOn
  field.placeholder = t(
    micOn
      ? '正在聆听…'
      : active
        ? '输入新的指令以调整…'
        : native
          ? '说出或输入你想做的事…'
          : en
            ? 'Type a command…'
            : '输入你想做的事…',
  )
}

function render(state) {
  clearTimeout(hideTimer)
  phase = state.phase
  const review = phase === 'review'
  $('feedback').dataset.phase = phase
  $('feedback').hidden = !state.text
  if (state.text) {
    const prefix =
      (en
        ? { thinking: 'Observing  ·  ', review: 'Review  ·  ', running: 'Acting  ·  ' }
        : { thinking: '正在观察  ·  ', review: '请确认  ·  ', running: '执行中  ·  ' })[phase] || ''
    $('status').textContent = prefix + t(state.text)
    $('status').title = state.text
  }
  reviewId = state.id
  $('review').hidden = !review
  $('resume').hidden = phase !== 'paused'
  $('dismiss').hidden = review || ['paused', 'running', 'thinking'].includes(phase)
  if (review) $('why').textContent = state.review || t('请检查执行目标和内容。')
  if (['done', 'idle'].includes(phase) && state.text?.length < 28)
    hideTimer = setTimeout(() => ($('feedback').hidden = true), 3400)
  refresh()
}

function report(e) {
  render({ phase: 'error', text: e.message || String(e) })
}

function configure(settings) {
  cfg = settings
  document.body.classList.toggle('desktop', cfg.desktop)
  $('model').textContent =
    cfg.mode === 'vision' ? caps.model : cfg.mode === 'live' ? 'Realtime' : t('本地模式')
  $('scope').textContent =
    t('主屏幕') +
    '  ·  ' +
    $('model').textContent +
    (cfg.guide ? (en ? '  ·  Guide only' : '  ·  仅标注') : '')
  $('prompt').value = ''
  $('ink').replaceChildren()
  closeSettings()
  render({ phase: 'idle' })
  if (cfg.mode === 'live') {
    liveReady = false
    render({ phase: 'idle', text: '正在连接实时模型…' })
  }
  field.focus({ preventScroll: true })
}

function notice() {
  const desktop = $('target').value === 'desktop'
  const mode = $('mode').value
  $('preferences').hidden = mode === 'local'
  $('fastBox').hidden = !desktop || $('guide').checked
  const parts = []
  if (desktop) parts.push('将获得主屏鼠标及键盘控制权。移动鼠标可接管，1 秒内双按 Esc 退出。')
  if (mode === 'vision' && caps.textOnly) {
    parts.push(
      '会将' +
        (desktop ? '主屏本地 OCR 提取的文字和位置' : '练习画布的控件与文字') +
        '、指令和近期操作发给 ' +
        caps.endpoint +
        '。不发送图片。主屏需要 Tesseract。',
    )
    if (caps.endpoint?.startsWith('http:')) parts.push('当前使用明文 HTTP，仅在可信网络测试非敏感内容。')
  } else if (mode === 'vision') {
    parts.push(
      '每轮会向 ' +
        caps.endpoint +
        ' 发送' +
        (desktop ? '整个主屏' : '练习画布') +
        '的截图、指令和近期操作。语音在本机转写。',
    )
    if (caps.endpoint?.startsWith('http:')) parts.push('当前使用明文 HTTP，请仅在可信网络中测试非敏感内容。')
  } else if (mode === 'live') {
    parts.push(
      '执行时或开启麦克风后，会持续向 OpenAI 发送' +
        (desktop ? '主屏' : '画布') +
        '画面，开启麦克风还会发送声音。将产生 API 费用。',
    )
  } else
    parts.push(
      desktop
        ? '不向模型发送画面。坐标范围为 0 到 1000，例如“圈出 500,500 中心”。'
        : '可试试“换成松林，然后把标题改成 远山”。本地模式不连接模型。',
    )
  if (!$('fastBox').hidden && $('fastClicks').checked)
    parts.push('免确认点击可能意外提交或删除数据。请只在测试环境开启。')
  if (en) {
    parts.length = 0
    if (desktop)
      parts.push(
        'This grants control of your mouse and keyboard on the primary display. Move the mouse to take over. Press Esc twice in one second to exit.',
      )
    if (mode === 'vision' && caps.textOnly) {
      parts.push(
        'Sends ' +
          (desktop ? 'text and positions from local desktop OCR' : 'canvas controls and text') +
          ', instructions and recent actions to ' +
          caps.endpoint +
          '. No images. Desktop OCR needs Tesseract.',
      )
      if (caps.endpoint?.startsWith('http:'))
        parts.push('Unencrypted HTTP. Only test non-sensitive data on a trusted network.')
    } else if (mode === 'vision') {
      parts.push(
        'Sends ' +
          (desktop ? 'the entire display' : 'only the practice canvas') +
          ', instructions and recent actions to ' +
          caps.endpoint +
          ' each step. Speech is transcribed locally.',
      )
      if (caps.endpoint?.startsWith('http:'))
        parts.push('Unencrypted HTTP. Only test non-sensitive data on a trusted network.')
    } else if (mode === 'live')
      parts.push(
        'Sends ' +
          (desktop ? 'the display' : 'the canvas') +
          ' to OpenAI during tasks and while listening. Microphone audio is streamed while enabled. API charges apply.',
      )
    else
      parts.push(
        desktop
          ? 'No images are sent. Coordinates run from 0 to 1000. Try “mark 500,500 Center”.'
          : 'Try “Use forest then change title to The Summit”. Local mode works offline.',
      )
    if (!$('fastBox').hidden && $('fastClicks').checked)
      parts.push('Unreviewed clicks may submit or delete data. Use only in a test environment.')
  }
  $('notice').textContent = parts.join(' ')
  $('apply').textContent = t(desktop ? '开启主屏控制' : mode === 'local' ? '应用' : '同意并启用')
}

function showSettings(desktop = cfg.desktop) {
  if (settingsOpen) return closeSettings()
  call('pause')
  if (micOn) call('mic', false)
  settingsOpen = true
  $('settings').hidden = false
  $('target').value = desktop ? 'desktop' : 'lab'
  $('mode').value = cfg.mode
  $('speed').value = cfg.speed
  $('instructions').value = cfg.instructions
  $('guide').checked = cfg.guide
  $('fastClicks').checked = cfg.fastClicks
  notice()
}
function closeSettings() {
  settingsOpen = false
  $('settings').hidden = true
}
function submit(value) {
  if (!value.trim()) return
  field.value = ''
  closeSettings()
  refresh()
  call('submit', value).catch(report)
}
function endListening() {
  endMic()
  micOn = false
  $('mic').disabled = false
  refresh()
}

async function listen() {
  if (!native) return report('浏览器练习页只接收文字。桌面版支持本地中英语音输入。')
  if (micOn) return call('mic', false)
  $('mic').disabled = true
  try {
    const rate = await call('mic', true)
    if (rate && (await openMic(rate))) {
      micOn = true
      refresh()
    }
  } catch (e) {
    await call('mic', false)
    report(e.name === 'NotAllowedError' ? '请允许使用麦克风并重试' : e)
  } finally {
    $('mic').disabled = false
  }
}

async function reply({ id, op, value }) {
  try {
    let result
    if (op === 'frame') result = await getFrame()
    else if (op === 'bounds') result = bounds()
    else if (op === 'controls')
      result = {
        ...anchors(),
        selected: document.querySelector('.poster').dataset.theme,
        currentTitle: $('title').value,
        favorite: $('star').getAttribute('aria-pressed') === 'true',
      }
    else if (op === 'perform') {
      acting = new AbortController()
      await perform(value.action, value, acting.signal)
    }
    native.reply(id, result)
  } catch (e) {
    native.reply(id, { error: e.message })
  }
}

function event(op, data) {
  switch (op) {
    case 'state':
      render(data)
      break
    case 'configured':
      configure(data)
      break
    case 'liveReady':
      liveReady = data
      if (data) render({ phase: 'idle', text: '实时模型已连接' })
      break
    case 'error':
      report(data)
      break
    case 'request':
      reply(data)
      break
    case 'cancel':
      acting?.abort()
      cancelLab()
      break
    case 'endCapture':
      endCapture()
      break
    case 'endMic':
      endListening()
      break
    case 'transcript':
      if (micOn) field.placeholder = data.final ? '正在聆听…' : data.text
      break
  }
}

localize()
icons()
if (native) {
  document.body.classList.add('native')
  document.querySelector('.traffic').hidden = false
  native.listen(event)
  caps = await call('boot')
  $('help').textContent =
    (caps.hotkey
      ? caps.hotkey.replaceAll('+', ' + ') + (en ? ' to toggle   ·   ' : ' 唤出或收起   ·   ')
      : '') + (en ? 'Double Esc to exit' : '双按 Esc 退出')
  new ResizeObserver(() => {
    if (cfg.desktop) call('layout', $('dock').offsetHeight)
  }).observe($('dock'))
} else {
  $('computer').hidden = true
  $('mic').hidden = true
  $('target').disabled = true
  $('hint').textContent = t('在这里试用文字指令，操作仅作用于这张海报。')
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.repeat) {
      closeSettings()
      local.escape()
    }
  })
}
$('mode').querySelector('[value=vision]').disabled = !caps.vision
$('mode').querySelector('[value=live]').disabled = !caps.live
if (caps.vision)
  $('mode').querySelector('[value=vision]').textContent =
    (caps.textOnly ? 'OCR · ' : en ? 'Vision · ' : '视觉 · ') + caps.model
setupLab(
  () => {
    if (['running', 'thinking'].includes(phase)) call('pause')
  },
  (a) => {
    if (native && a) call('anchors', a)
  },
)
$('compose').onsubmit = (e) => {
  e.preventDefault()
  submit(field.value)
}
field.oninput = refresh
$('apply').onclick = async () => {
  $('apply').disabled = true
  try {
    await call('configure', {
      desktop: $('target').value === 'desktop',
      mode: $('mode').value,
      speed: $('speed').value,
      instructions: $('instructions').value,
      guide: $('guide').checked,
      fastClicks: $('fastClicks').checked,
    })
  } catch (e) {
    closeSettings()
    report(e)
  } finally {
    $('apply').disabled = false
  }
}
for (const id of ['mode', 'target', 'guide', 'fastClicks']) $(id).onchange = notice
for (const id of ['config', 'more', 'connection']) $(id).onclick = () => showSettings()
$('computer').onclick = () => showSettings(true)
$('closeSettings').onclick = closeSettings
$('forget').onclick = () => {
  closeSettings()
  call('reset')
}
$('dismiss').onclick = () => {
  $('feedback').hidden = true
}
$('allow').onclick = () => call('review', { id: reviewId, accept: true })
$('deny').onclick = () => call('review', { id: reviewId, accept: false })
$('stop').onclick = () => call('stop')
$('erase').onclick = () => call('erase')
$('resume').onclick = () => call('resume')
$('mic').onclick = listen
$('leave').onclick = () => call('exit')
for (const id of ['quit', 'minimize', 'maximize']) $(id).onclick = () => call(id)
for (const b of $('ideas').children) b.onclick = () => submit(b.dataset.prompt)
document.addEventListener('pointerdown', (e) => {
  if (settingsOpen && !e.target.closest('#settings,#config,#connection,#computer,#more')) closeSettings()
})
refresh()
document.body.dataset.ready = 'yes'
