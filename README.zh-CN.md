<div align="center">

# Open Skydive

**用语音和文字操作电脑。框选模型能看的区域，随时接管或改口。**

[**跨窗口比价 ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4) · [**语音改期 ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4) · [**下载 v0.2.0**](https://github.com/Valen-Team/open-skydive/releases/tag/v0.2.0) · [**English**](README.md)

[![从左侧报价表筛选供应商，在右侧填写采购理由并保存草稿](docs/media/quotes.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4)

</div>

## 两段桌面实录

**[读四份报价，跨窗口填写采购草稿 · 完整 MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4)**

要买 8 套设备，含运费不超过 400 美元，两天内送达。单价最低的 Oak 需要三天。Open Skydive 用本地 OCR 读取报价表，把文字和位置交给 DeepSeek Flash，在另一扇窗口里填入 **Cedar、387 美元、两天到货**，并写明怎么算的。8 × 45 美元加上 27 美元运费，刚好是 387 美元。

这次从发出指令到模型核对草稿，用了 19.92 秒，含等待确认的时间。任务报告记录了 8 个动作、8 次模型调用和服务商上报的 11,708 个 token。这是一次成功运行的数据。

**[说出时间，保存前接管并改期 · 带声音的 MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4)**

[![语音选中上午场，填好标题后中断保存，改选晚场再保存](docs/media/agenda.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4)

本地语音识别听到合成语音说 “Click morning slot”，选中上午场。接着用文字填入课程标题。确认保存前，鼠标在控制条外点击，第一次保存被取消。新指令把课程改到晚场，最终只保存了晚场的《Practical Color Theory》。全程使用本地指令和 OCR。

两段录像使用隔离的 Linux X11 桌面、模拟数据和可编辑的测试窗口。应用实际发送鼠标和键盘事件。[录制脚本](tools/demo-workflow.mjs)负责输入指令、代点确认并模拟接管。比价时，脚本从原表独立计算正确答案，保存前检查表单，保存后回读草稿。改期时，脚本先确认没有写入上午场，再检查晚场和标题。试录中出现过漏读和算错的情况，处理真实数据时仍需逐项核对。[复现方法和限制](docs/testing.md)

## 下载与运行

| 版本 | 使用方法 |
| --- | --- |
| [离线练习画布 · HTML](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/open-skydive.html) | 浏览器打开文件，输入 `换成日落，然后把标题改成 远山`，再试 `圈出收藏按钮`。只对海报生效，无需账号、密钥或桌面权限。 |
| [Linux x64 便携包](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/open-skydive-linux-x64.tar.gz) · [SHA-256 校验文件](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/open-skydive-linux-x64.tar.gz.sha256) | 内含 Electron，无需安装 Node.js。压缩包**未签名**，请先校验，再解压运行 `./open-skydive`。控制桌面需要 X11。[安装说明](docs/packaging.md) |

### 从源码启动

需要图形桌面、Node.js 22.12 以上版本和 npm。推荐 Node 24。

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

默认进入练习画布。要用中英语音，在源码目录运行 `npm run voice:install`，或在解压目录运行 `./install-voice`。安装器会下载并校验 134 MB 的[本地语音包](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models)。重启后点麦克风开始说话，点波形断开收音。只体验浏览器画布可以运行 `npm run demo`。

## 先圈出，再点击

1. 打开测试窗口，进入「控制电脑 → 框选工作区」。选中主屏上的一块区域，勾选「只标注，不操作」，输入 `圈出 500,500 中心`。横纵坐标各为 0 到 1000，相对于选区。
2. 安装 Tesseract 和英文语言包，在「本地指令」中启用「本地文字定位」。确保能看到目标文字，再试 `圈出“Save note”`。要识别中文，另装简体中文语言包并设置 `SKYDIVE_OCR_LANG=eng+chi_sim`。
3. 关闭只标注模式，试 `点击“Save note”`。也可以组合指令，例如 `点击“Enter title”；输入“旅行计划”`。确认前先检查控件、窗口和输入内容。
4. 执行中移动鼠标即可暂停。等待确认时，在控制条外点击可接管。输入新指令改动计划，或点「继续执行」。**一秒内按两次 Esc 退出桌面控制。**

**选区限制截图、OCR 和指针目标。键盘输入仍由当前焦点窗口接收，可能在选区外。** 桌面输入、快捷键、拖动、双击和右击始终需要确认。普通点击默认需要确认，建议保持默认值。

本地和 DeepSeek 的 OCR 点击都需要确认。指针移到目标后，应用会重新读取文字。若控件消失、出现重名或位置改变超出容差，点击会被取消。复核仍可能漏掉变化，已经发出的输入也无法靠停止命令撤销。

## 模型与隐私

默认使用本地指令。在源码目录将 [`.env.example`](.env.example) 复制为 `.env`，或给[便携包配置启动环境](docs/packaging.md)。重启后打开设置，核对服务地址和发送范围再启用模型。不要上传密钥。

| 模式 | 发送给模型的内容 | 适用场景 |
| --- | --- | --- |
| 本地指令 | 无模型请求，语音和可选 OCR 在本机处理 | 固定指令、按文字定位、操作组合 |
| DeepSeek Flash | 指令、近期操作、OCR 文字和坐标，或练习画布控件 | 文字按钮、表格和表单 |
| Responses 视觉模型 | 指令、近期操作和每次决策时的截图 | 图标、图表和复杂布局 |
| OpenAI Realtime | 指令、执行或收音期间的采样画面、开启麦克风后的音频 | 实验性实时语音控制 |

代理使用 `BASE_URL` 和 `AUTH_TOKEN`。仅默认代理模型 `deepseek-v4.1-flash` 走文字路径，其他模型 ID 使用带截图的 Responses 接口。直连 OpenAI 使用 `OPENAI_API_KEY`。Realtime 直接连接 OpenAI。

同一服务和密钥支持两种模型时，可同时设置 `SKYDIVE_MODEL` 和 `SKYDIVE_ALTERNATE_MODEL`。重启一次后即可在设置中切换，文字请求失败不会自动改发截图。

OCR 文字也可能包含隐私。未框选时，桌面捕获范围是主屏。请使用可信的 HTTPS 服务和测试账号，费用和数据留存取决于服务商。停止任务后要单独点击波形才能结束收音。X11 输入文字会临时使用剪贴板，并尽量恢复原有纯文本。

**任务完成后，展开摘要**就能看到观察、确认、暂停和执行各用了多久。模型报告输入和输出 token 时会显示实际数值，缺失时会标出未完整上报。[任务报告](src/activity.mjs)只在内存中保存时间、动作类型和用量。近期对话另行保留，点「重置记忆」清除。

## 验证范围

中英文画布已在 Chromium 的桌面和手机尺寸下测试。Linux X11 在隔离显示器上实测了鼠标键盘、移动目标、接管、合成语音、本地识别和真实模型调用。macOS 的 CoreGraphics 适配仍需真机验证，输入需要辅助功能权限，桌面捕获和语音分别需要录屏与麦克风权限。Realtime 只完成了协议模拟测试。Windows 和 Wayland 可以使用练习画布。

[运行测试](docs/testing.md) · [构建 Linux 包](docs/packaging.md) · [动作协议](src/actions.mjs) · [中断与恢复](src/session.mjs)

<details>
<summary><b>v0.1.0 录屏与历史测速</b></summary>

[语音换色与标注](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4) · [桌面操作](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4) · [OCR 圈选](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/ocr-guide.mp4) · [首版下载](https://github.com/Valen-Team/open-skydive/releases/tag/v0.1.0)

[![语音换色、文字改标题、圈出收藏按钮](docs/media/canvas.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4)

首版在同一张[测试截图](tests/note.jpg)上定位 Save note 按钮，每条路径各跑五次。DeepSeek 加本地 OCR 成功中位耗时 594 毫秒，命中 5/5。GPT-6 Luna 直接看图为 2.33 秒，命中 4/5，另一次超时。计时截至动作就绪，不含实际点击。两条路径输入不同，结果不代表本版或完整任务的速度。[查看原始数据](docs/benchmark.md)

</details>

本项目参考 [OpenAI Skydive 的公开行为](https://openai.com/index/meet-skydive/)，使用 [REA](https://github.com/morluto/rea) 做静态分析后独立实现，与 OpenAI 无隶属关系。未包含原应用或专有推理服务。[逆向证据与实现边界](docs/observations.md)
