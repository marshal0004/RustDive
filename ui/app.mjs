import { en, t, localize } from './language.mjs'
import { defaults, Session } from '../src/session.mjs'
import { showReport } from './activity.mjs'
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
  region = null,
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
  showReport(state.report)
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
  if (!state.report?.requests.length && ['done', 'idle'].includes(phase) && state.text?.length < 28)
    hideTimer = setTimeout(() => {
      if (!$('activity').open) $('feedback').hidden = true
    }, 5000)
  refresh()
}

function report(e) {
  render({ phase: 'error', text: e.message || String(e) })
}

function configure(settings) {
  cfg = settings
  document.body.classList.toggle('desktop', cfg.desktop)
  const selected = cfg.modelSlot === 'alternate' ? caps.alternate : caps
  $('model').textContent =
    cfg.mode === 'vision' ? selected.model : cfg.mode === 'live' ? 'Realtime' : t('本地模式')
  $('model').title = $('model').textContent
  $('scope').textContent =
    (cfg.region ? t('工作区') + ' ' + cfg.region.width + '×' + cfg.region.height : t('主屏幕')) +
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
  const model = mode === 'alternate' ? caps.alternate : mode === 'vision' ? caps : null
  const area = desktop ? (region ? (en ? 'the selection' : '所选区域') : t('整个主屏')) : t('练习画布')
  $('ocrBox').hidden = !desktop || mode !== 'local'
  $('regionBox').hidden = !desktop
  $('fullScreen').hidden = !region
  $('regionLabel').textContent = region ? region.width + ' × ' + region.height : t('整个主屏')
  $('preferences').hidden = mode === 'local'
  $('fastBox').hidden = !desktop || $('guide').checked
  const parts = []
  if (desktop)
    parts.push(
      en
        ? 'Move the mouse to take over. Press Esc twice in one second to exit desktop control.'
        : '将获得鼠标及键盘控制权。移动鼠标可接管，1 秒内双按 Esc 退出。',
    )
  if (model) {
    if (model.textOnly) {
      const data = desktop
        ? en
          ? 'text and positions from local OCR of ' + area + ' (requires Tesseract)'
          : '本机 Tesseract 从' + area + '提取的文字和位置'
        : en
          ? 'canvas controls and text'
          : '练习画布的控件与文字'
      parts.push(
        en
          ? 'Sends ' + data + ', instructions and recent actions to ' + caps.endpoint + '. No images.'
          : '将' + data + '、指令和近期操作发给 ' + caps.endpoint + '。不发送图片。',
      )
    } else {
      parts.push(
        en
          ? 'Each step sends a screenshot of ' +
              area +
              ', instructions and recent actions to ' +
              caps.endpoint +
              '. Speech is transcribed locally.'
          : '每轮会向 ' + caps.endpoint + ' 发送' + area + '的截图、指令和近期操作。语音在本机转写。',
      )
    }
    if (caps.endpoint?.startsWith('http:'))
      parts.push(
        en
          ? 'Unencrypted HTTP. Only test non-sensitive data on a trusted network.'
          : '当前使用明文 HTTP，仅在可信网络测试非敏感内容。',
      )
  } else if (mode === 'live') {
    parts.push(
      en
        ? 'Streams ' +
            area +
            ' to OpenAI during tasks and while listening. Microphone audio is streamed while enabled. API charges apply.'
        : '执行时或开启麦克风后，会持续向 OpenAI 发送' +
            area +
            '画面，开启麦克风还会发送声音。将产生 API 费用。',
    )
  } else if (desktop) {
    parts.push(
      en
        ? 'Local mode works offline. Coordinates run from 0 to 1000. Try “mark 500,500 Center”.'
        : '本地模式不连接模型。坐标范围为 0 到 1000，例如“圈出 500,500 中心”。',
    )
  } else {
    parts.push(
      en
        ? 'Try “Use forest then change title to The Summit”. Local mode works offline.'
        : '可试试“换成松林，然后把标题改成 远山”。本地模式不连接模型。',
    )
  }
  if (!$('fastBox').hidden && $('fastClicks').checked)
    parts.push(
      en
        ? 'Unreviewed clicks may submit or delete data. OCR clicks still require approval.'
        : '免确认点击可能意外提交或删除数据。按 OCR 文字点击仍需确认。',
    )
  if (!$('ocrBox').hidden && $('localOcr').checked)
    parts.push(
      en
        ? 'Tesseract reads a local screen capture to find one exact text match. Try “circle Save note”.'
        : '用 Tesseract 在本机截屏，按文字精确匹配唯一控件。例如“圈出 Save note”。',
    )
  if (desktop && region)
    parts.push(
      en
        ? 'Pointer targets stay in the selection. Keyboard input still goes to the focused window.'
        : '仅在选区内定位指针。键盘输入仍由焦点窗口接收。',
    )
  $('notice').textContent = parts.join(' ')
  $('apply').textContent =
    model && !model.textOnly
      ? desktop
        ? en
          ? 'Allow screenshots & control'
          : '允许截图并控制'
        : en
          ? 'Allow canvas screenshots'
          : '允许画布截图'
      : t(desktop ? '开启主屏控制' : mode === 'local' ? '应用' : '同意并启用')
}

function showSettings(desktop = cfg.desktop) {
  if (settingsOpen) return closeSettings()
  call('pause')
  if (micOn) call('mic', false)
  settingsOpen = true
  $('settings').hidden = false
  $('target').value = desktop ? 'desktop' : 'lab'
  region = cfg.region ?? null
  $('mode').value = cfg.mode === 'vision' && cfg.modelSlot === 'alternate' ? 'alternate' : cfg.mode
  $('speed').value = cfg.speed
  $('instructions').value = cfg.instructions
  $('guide').checked = cfg.guide
  $('localOcr').checked = !!cfg.localOcr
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
    if (op === 'frame') result = await getFrame(value)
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
      if (micOn) field.placeholder = data.final ? t('正在聆听…') : data.text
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
if (native) {
  const label = (profile) => (profile.textOnly ? 'OCR · ' : en ? 'Vision · ' : '视觉 · ') + profile.model
  if (caps.vision) {
    const primary = $('mode').querySelector('[value=vision]')
    primary.textContent = label(caps)
    if (caps.alternate) primary.after(new Option(label(caps.alternate), 'alternate'))
  }
  $('modelHelp').hidden = false
  $('modelHelp').open = !caps.vision
  $('modelSetup').textContent = en
    ? 'For model access, copy .env.example to .env if needed and add your provider credentials. To switch models on the same service, set SKYDIVE_MODEL and SKYDIVE_ALTERNATE_MODEL. Restart after editing .env. Switch here without restarting.'
    : '首次使用可将 .env.example 复制为 .env，填写服务商地址和密钥。若同一服务支持两种模型，可同时设置 SKYDIVE_MODEL 和 SKYDIVE_ALTERNATE_MODEL。修改文件后重启应用，之后在这里直接切换。'
  // Keep the active provider visible after a language change reloads the renderer.
  if (caps.settings.mode !== 'local' || caps.settings.desktop) configure(caps.settings)
}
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
      region,
      localOcr: $('localOcr').checked,
      desktop: $('target').value === 'desktop',
      mode: $('mode').value === 'alternate' ? 'vision' : $('mode').value,
      modelSlot: $('mode').value === 'alternate' ? 'alternate' : 'primary',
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
for (const id of ['mode', 'target', 'guide', 'fastClicks', 'localOcr']) $(id).onchange = notice
for (const id of ['config', 'more', 'connection']) $(id).onclick = () => showSettings()
$('computer').onclick = () => showSettings(true)
$('crop').onclick = async () => {
  $('crop').disabled = true
  try {
    const selected = await call('selectRegion', en ? 'en' : 'zh')
    if (selected) region = selected
    notice()
  } catch (e) {
    report(e)
  } finally {
    $('crop').disabled = false
  }
}
$('fullScreen').onclick = () => {
  region = null
  notice()
}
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
