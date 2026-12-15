<div align="center">

# Open Skydive

**用语音和文字操作电脑，随时改口、标注或接管。**

[**观看录屏 ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4) · [**下载第一版**](https://github.com/Valen-Team/open-skydive/releases/tag/v0.1.0) · [**English**](README.md)

[![语音换色、文字改标题、圈出收藏按钮](docs/media/canvas.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4)

<sub>桌面版实录。合成语音通过本地识别切换日落配色，随后用文字改标题、圈出收藏按钮。</sub>

</div>

## 先玩 30 秒

下载[离线练习画布](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.html)，用浏览器打开，输入 **换成日落，然后把标题改成 远山**，再试 **圈出收藏按钮**。练习只作用于海报，不需要注册、配置密钥或共享屏幕。

[带声音的演示 ↗](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4) · [桌面操作录屏 ↗](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4) · [单文件离线版 ↗](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.html)

## 运行桌面版

需要图形桌面和 Node.js 22.12 以上版本，推荐使用 Node 24 LTS。

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

默认进入练习画布。要用中英语音，先运行一次 `npm run voice:install`，安装校验过的 134 MB 本地语音包，再重启应用。点麦克风开始说话，点波形断开收音。只体验网页版可以直接运行 `npm run demo`。

## 从标注开始

在「控制电脑」中选「只标注，不操作」，输入 `圈出 500,500 中心`。横纵坐标各为 0 到 1000。关闭只标注模式后，可以在测试窗口里试 `点击 300,450`、`输入 旅行计划` 或 `向下滚动`。

![在独立窗口中确认点击、输入、标注和手动接管](docs/media/desktop.gif)

**移动鼠标即可接管，1 秒内按两次 Esc 退出控制。** 点击、键盘输入和拖动默认需要确认。停止动作后麦克风可以继续聆听，点击波形可单独关掉。Linux X11 的文字输入临时使用剪贴板，并尽可能恢复原有纯文本。

## 选择模型

把 [`.env.example`](.env.example) 复制为本地 `.env`，按需填写并重启。在设置里选模型。默认使用离线指令。

| 路径 | 模型能看到什么 | 用途 |
| --- | --- | --- |
| 本地指令 | 不发送数据 | 坐标操作、固定指令、画布演练 |
| DeepSeek Flash | 本机 OCR 提取的文字和坐标，或练习画布的控件信息 | 有文字的按钮和输入框 |
| 视觉模型 | 每轮决策时的截图 | 图标、图表和复杂布局 |
| Realtime | 采样画面和开启收音后的实时音频 | 实验性多模态控制 |

代理配置使用 `BASE_URL` 和 `AUTH_TOKEN`。默认模型为 `deepseek-v4.1-flash`，实测端点不接收图片。操作真实桌面需要安装 Tesseract。中文界面请额外安装简体中文语言包并设置 `SKYDIVE_OCR_LANG=eng+chi_sim`。接入支持图片的 Responses 服务时，可改设 `SKYDIVE_MODEL=gpt-6-luna`。直连 OpenAI 的公开 API 使用 `OPENAI_API_KEY`。

模型模式会发送指令和近期操作。屏幕文字和图像可能包含隐私，请使用可信 HTTPS 服务，在测试环境中操作。费用和留存策略取决于服务商。不要提交 `.env`。

## 速度实测

用同一张[测试截图](tests/note.jpg)定位 Save note 按钮，每条路径各跑五次。DeepSeek 加本地 OCR 的成功中位耗时为 **594 毫秒，命中 5/5**。GPT-6 Luna 直接看图为 **2.33 秒，命中 4/5**，另一次超时。计时截至动作就绪，不含实际点击。两者输入不同，不能据此推断其他任务或官方系统速度。[查看原始数据](docs/benchmark.md)

## 验证范围

中英文网页已通过桌面和移动尺寸的 Chromium 测试。Linux X11 已在隔离显示器上实测鼠标键盘、接管、合成音频输入、本地识别和真实模型调用。macOS 的 CoreGraphics 适配仍需真机验证，需要辅助功能权限，模型控制和语音分别需要录屏与麦克风权限。Realtime 目前完成协议模拟测试。Windows 和 Wayland 可以使用练习画布。

本项目参考 [OpenAI Skydive 的公开行为](https://openai.com/index/meet-skydive/)，使用 [REA](https://github.com/morluto/rea) 做静态分析后独立实现，与 OpenAI 无隶属关系。未包含原应用或专有推理服务。[逆向证据与实现边界](docs/observations.md) · [测试方法](docs/testing.md)
