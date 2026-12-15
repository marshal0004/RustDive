const requested =
  new URLSearchParams(location.search).get('lang') || localStorage.getItem('language') || navigator.language
export const en = !requested.toLowerCase().startsWith('zh')

const translations = {
  解锁已保存的连接: 'Unlock saved connection',
  请指定向上或向下滚动: 'Please specify scroll up or down.',
  滚动距离不能为负数: 'Use a positive scroll distance.',
  请提供简短的控件文字: 'Enter a short control label.',
  模型连接: 'Model connection',
  '指令包含撤回或条件，请明确要执行的操作': 'Please confirm the intended action without conditions.',
  连接模型: 'Connect model',
  '没有听清指令，请重试': 'Could not hear the command clearly. Please try again.',
  运行示例: 'Run demo',
  试试桌面标注: 'Annotate desktop',
  启用桌面标注: 'Enable annotations',
  '只在屏幕上标注，不点击或输入。1 秒内双按 Esc 退出。':
    'Only draw on your screen. No clicking or typing. Press Esc twice in one second to exit.',
  '试试“圈出 500,500 中心”': 'Try “mark 500,500 Center”',
  '一键换配色、改标题、圈出收藏。仅在这张海报上离线运行，无需 API 密钥。':
    'Change the colors, edit the title and circle Favorite. This poster demo runs offline without an API key.',
  '只标注已开启。试试“圈出收藏按钮”。': 'Guide only is on. Try “Circle Favorite”.',
  '把标题改成 Golden Hour': 'Change title to Golden Hour',
  '把标题改成 Pine Trails': 'Change title to Pine Trails',
  把配色换成森林: 'Use forest',
  服务商: 'Provider',
  'DeepSeek 视觉': 'DeepSeek Vision',
  '语音控制仍在测试中，桌面单击需要确认。': 'Voice control is experimental. Desktop clicks require approval.',
  '可能产生 API 费用。连接失败时不会切换到其他服务。':
    'API charges may apply. A failed connection never switches to another provider.',
  兼容服务: 'Compatible service',
  服务地址: 'Base URL',
  主模型: 'Model ID',
  备选模型: 'Alternate ID',
  可选: 'Optional',
  'API 密钥': 'API key',
  输入新密钥: 'Enter a new key',
  使用系统加密存储: 'Remember with system encryption',
  清除连接: 'Clear connection',
  应用连接: 'Use connection',
  本地快捷指令: 'Local shortcuts',
  离线语音: 'Offline speech',
  下载语音包: 'Download speech pack',
  请先退出桌面控制: 'Exit desktop control first.',
  请检查语音包路径: 'Check the speech pack path.',
  '下载失败，请检查网络、curl 和 tar 后重试': 'Check your connection, curl and tar, then retry.',
  'Windows 未接受输入，请检查窗口和权限': 'Windows refused input. Check window permissions.',
  请先松开鼠标按键: 'Release the mouse buttons first.',

  退出: 'Exit',
  '检测到连续重复的动作，请接管或换个说法': 'Repeated action detected. Take over or rephrase your request.',
  缩放: 'Zoom',
  最小化: 'Minimize',
  本地模式: 'Local',
  控制电脑: 'Control desktop',
  练习画布: 'Practice canvas',
  清除标注: 'Clear marks',
  海报标题: 'Poster title',
  '在这里试用语音或文字指令，操作仅作用于这张海报。': 'Try voice or text. Only this poster changes.',
  '在这里试用文字指令，操作仅作用于这张海报。': 'Try a text command. Only this poster changes.',
  配色: 'Palette',
  海蓝: 'Sky',
  松林: 'Forest',
  日落: 'Sunset',
  还原: 'Reset',
  收藏: 'Favorite',
  已收藏: 'Saved',
  关闭设置: 'Close settings',
  控制设置: 'Controls',
  操作范围: 'Target',
  输入方式: 'Mode',
  主屏幕: 'Primary display',
  工作区: 'Workspace',
  整个主屏: 'Entire display',
  框选工作区: 'Select area',
  清除: 'Clear',
  请重新框选屏幕区域: 'Select a screen area again.',
  请将鼠标移回工作区: 'Move your pointer back to the workspace.',
  '屏幕比例已改变，请重新选取区域': 'Screen proportions changed. Select the area again.',
  本地指令: 'Local commands',
  本地文字定位: 'Find labels with local OCR',
  请在设置中启用本地文字定位: 'Enable “Find labels with local OCR” in Controls.',
  未找到匹配的文字: 'No exact text match. Check spelling or move the panel.',
  找到多个相同的控件: 'More than one match. Narrow the selected area.',
  视觉模型: 'Vision',
  如何配置模型: 'How to configure models',
  '目标已移动，已取消点击，请重新下令': 'Target moved. Click cancelled. Please try again.',
  '点击已中断，请重新下令': 'Click interrupted. Please issue a new command.',
  '所选模型未配置，请检查设置': 'This model is unavailable. Check your settings.',
  鼠标速度: 'Pointer speed',
  慢速: 'Slow',
  适中: 'Normal',
  快速: 'Fast',
  '只标注，不操作': 'Guide only',
  允许普通单击免确认: 'Skip review for ordinary clicks',
  自定义模型指令: 'Custom model instructions',
  '例如：每次只执行一步，用中文回答': 'Example: work one step at a time.',
  重置记忆: 'Forget history',
  应用: 'Apply',
  开启主屏控制: 'Enable desktop',
  同意并启用: 'Agree and enable',
  收起: 'Dismiss',
  取消: 'Cancel',
  确认执行: 'Approve',
  继续执行: 'Resume',
  发送指令: 'Enter a command',
  '说出或输入你想做的事…': 'Talk or type a request…',
  开始说话: 'Start listening',
  断开语音: 'Stop listening',
  执行指令: 'Run command',
  停止当前动作: 'Stop action',
  '正在聆听…': 'Listening…',
  退出控制: 'Leave desktop',
  换成日落: 'Use sunset',
  换成松林: 'Use forest',
  更改标题: 'Change title',
  圈出收藏按钮: 'Circle Favorite',
  在画布上移动鼠标可接管: 'Move the mouse over the canvas to take over',
  设置: 'Settings',
  '把标题改成 Cloud Nine': 'Change title to Cloud Nine',
  把配色换成日落: 'Use sunset',
  把配色换成松林: 'Use forest',
  已完成: 'Done',
  已重置记忆: 'History cleared',
  已停止: 'Stopped',
  已由你接管: 'You took over',
  '再按一次 Esc 退出': 'Press Esc again to exit',
  已取消操作: 'Cancelled',
  检测到新语音: 'Listening for a new request',
  正在听你的新指令: 'Listening for a new request',
  '请检查执行目标和内容。': 'Check the target and content before continuing.',
  '输入新的指令以调整…': 'Type to steer…',
  待确认: 'Review',
  试试这个配色: 'Choose this palette',
  在这里修改标题: 'Edit the title here',
  在这里切换配色: 'Change palette here',
  点这里收藏: 'Favorite here',
  恢复初始画面: 'Reset poster',
  已断开: 'Disconnected',
  '正在连接实时模型…': 'Connecting to Realtime…',
  实时模型已连接: 'Realtime connected',
  实时连接还未就绪: 'The live connection is not ready yet.',
  实时连接未就绪: 'The live connection is not ready yet.',
  实时画面不可用: 'Live screen capture is unavailable.',
  '未配置 DeepSeek 视觉模型密钥': 'Enter a DeepSeek Vision API key in Controls.',
  'DeepSeek 截图无效': 'Invalid screenshot for DeepSeek.',
  'DeepSeek 45 秒内没有响应': 'DeepSeek did not respond within 45 seconds.',
  'DeepSeek 连接失败或响应无效': 'DeepSeek is unreachable or sent an invalid response.',
  'DeepSeek 没有完成响应，已停止': 'DeepSeek returned an incomplete response. Stopped.',
  'Gemini Live 需要 GEMINI_API_KEY': 'Enter a Gemini Live API key in Controls.',
  'Gemini Live 模型名称无效': 'Invalid Gemini Live model ID.',
  'Gemini 屏幕帧无效': 'Invalid screen frame for Gemini.',
  'Gemini Live 连接超时': 'Gemini Live connection timed out.',
  'Gemini Live 连接失败，请检查网络、密钥和模型权限':
    'Could not connect to Gemini Live. Check your network, API key and model access.',
  'Gemini Live 连接已断开': 'Gemini Live disconnected.',
  'Gemini Live 连接已关闭': 'Gemini Live connection closed.',
  'Gemini Live 未接受请求，请检查模型和额度': 'Gemini Live rejected the request. Check the model and quota.',
  'Gemini Live 返回了无效事件': 'Gemini Live returned an invalid event.',
  'Gemini Live 返回了意外的工具调用': 'Gemini Live returned an unexpected tool call.',
  'Gemini Live 连接拥塞，已停止收音': 'Gemini Live connection is congested. Microphone stopped.',
  'Gemini Live 还未就绪': 'Gemini Live is not ready yet.',
  'Gemini Live 响应超时': 'Gemini Live response timed out.',
  仅标注模式下不能操作界面: 'Desktop actions are disabled in Guide only mode.',
  '本地模式支持换配色、改标题、收藏和标注。试试下方示例。':
    'Try changing the palette, editing the title or circling Favorite.',
  '试试「圈出 500,500 中心」「点击 250,400」或「向下滚动」。自然语言需要视觉模型。':
    'Try “mark 500,500 Center”, “click 250,400” or “scroll down”. For natural language, switch to Vision.',
  '运行 npm run voice:install 安装中英语音包': 'Install local speech with npm run voice:install',
  '无法确认目标窗口，已取消输入': 'Could not restore the target window. Typing cancelled.',
  请先切换到需要操作的窗口: 'Focus the target window first.',
  '操作位置被控制条遮挡，请拖动控制条后重试': 'The control bar overlaps the target. Drag it away and retry.',
  '仅标注模式下不能操作界面，请改用“圈出”或“指出”': 'Guide only is enabled. Try “Circle Favorite”.',
  不支持这个按键组合: 'Unsupported shortcut.',
  请先点击海报标题: 'Select the poster title first.',
  此操作仅适用于主屏幕: 'This action is available only on the desktop.',
  动作坐标或数值超出范围: 'Coordinates or values out of range.',
  '模型没有返回有效的 JSON 动作，已停止': 'Invalid model response. Stopped.',
  '模型连接失败，请检查网络和基础地址': 'Could not connect to the model. Check the endpoint.',
  '请在“隐私与安全性 → 辅助功能”中授权当前应用，然后重试':
    'Grant Accessibility access in Privacy & Security and retry.',
  '桌面控制需要 X11 会话': 'Desktop control requires an X11 session on Linux.',
  此系统暂不支持控制桌面: 'Desktop control is unavailable on this system.',
}
export function t(text) {
  if (!en || !text) return text
  if (Object.hasOwn(translations, text)) return translations[text]
  const deepseek = /^DeepSeek 请求失败 \(HTTP (\d+)\)/.exec(text)
  if (deepseek)
    return 'DeepSeek request failed (HTTP ' + deepseek[1] + '). Check the API key, access and quota.'
  const verbs = {
    点击: 'Click',
    双击: 'Double-click',
    右击: 'Right-click',
    移动: 'Move',
    标注: 'Mark',
    绘制: 'Draw',
    拖动: 'Drag',
    按下: 'Press',
    输入: 'Type',
    画箭头: 'Arrow',
    等待: 'Wait',
    滚动: 'Scroll',
    向上滚动: 'Scroll up',
    向下滚动: 'Scroll down',
  }
  return text.replace(
    /^(点击|双击|右击|移动|标注|绘制|拖动|按下|输入|画箭头|等待|滚动|向上滚动|向下滚动)(?= |$)/,
    (v) => verbs[v],
  )
}

export function localize() {
  document.documentElement.lang = en ? 'en' : 'zh-CN'
  if (en) {
    const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (it.nextNode()) {
      const node = it.currentNode,
        key = node.nodeValue.trim()
      if (key) node.nodeValue = node.nodeValue.replace(key, t(key))
    }
    for (const attr of ['title', 'placeholder', 'aria-label', 'data-prompt']) {
      for (const el of document.querySelectorAll('[' + attr + ']'))
        el.setAttribute(attr, t(el.getAttribute(attr)))
    }
  }
  const language = document.getElementById('language')
  language.textContent = en ? '中文' : 'EN'
  language.onclick = () => {
    localStorage.setItem('language', en ? 'zh' : 'en')
    const url = new URL(location.href)
    if (url.searchParams.has('lang')) {
      url.searchParams.set('lang', en ? 'zh' : 'en')
      location.replace(url)
    } else location.reload()
  }
}
