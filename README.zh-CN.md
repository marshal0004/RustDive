<div align="center">

# Open Skydive

**用语音或文字操作电脑。在屏幕上核对目标，随时接管或改口。**

[**下载安装**](https://github.com/Valen-Team/open-skydive/releases/latest) · [**跨窗口比价 ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4) · [**语音改期 ↗**](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4) · [**English**](README.md)

</div>

## 下载安装

本指南适用于 **0.3.0**。打开 [GitHub 发布页](https://github.com/Valen-Team/open-skydive/releases)，核对版本号，在 **Assets** 中选一个适合这台电脑的文件。桌面包已包含 Electron。只用文字就能开始，无需账号、密钥、麦克风或语音包。

| 电脑 | 安装和打开方式 | 使用前须知 |
| --- | --- | --- |
| macOS · Apple 芯片（arm64） | 打开 `.dmg`，把 **Open Skydive** 拖到「应用程序」。也可直接运行 `.pkg` 安装器。 | 应用仅有临时签名（ad hoc），没有 Developer ID 签名，也未经过 Apple 公证。系统可能阻止安装或启动。 |
| Windows · x64 | 用自己的普通账号运行 `.exe` 安装器，从「开始」菜单打开 **Open Skydive**。 | 安装器未签名。Win32 控制功能已用模拟输入进行自动化测试，**尚未在 Windows 真机上验证安装和桌面控制**。 |
| Debian 或 Ubuntu · x64 | 用系统软件包安装器打开 `_amd64.deb` 文件，装好后从应用菜单启动 **Open Skydive**。 | 控制桌面需要 X11 会话。在 Wayland 下请使用练习画布。 |
| Linux · x64 便携包 | 解压 `open-skydive-linux-x64.tar.gz`，保留完整目录。以普通桌面用户身份进入解压目录，运行 `./open-skydive`。 | 需要 glibc、Electron 依赖库和可用的 Chromium 沙箱。[便携包说明](docs/packaging.md) |
| 浏览器 | 在本地打开 `open-skydive.html`。 | 离线练习画布接受文字指令，只会改变海报。 |

**先核对下载文件。** 将文件的 SHA-256 值与同一版本中配套的 `.sha256` 文件比对。校验能发现文件损坏或版本不符，无法验证发布者身份。如果系统阻止运行，或你不确定文件来源，请保留安全防护，先试试 [v0.3.0 离线画布](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive.html)。

## 从练习画布到控制电脑

1. **先改海报。** 在「练习画布」输入 `换成日落，然后把标题改成 远山`，再试 `圈出收藏按钮`。操作只对这张海报生效。
2. **在真实窗口画个圈。** 打开一份测试文档，选择「控制电脑 → 框选工作区」，框住主屏上的一块区域。保留「本地指令」，勾选「只标注，不操作」，开启主屏控制。试试 `圈出 500,500`，横纵坐标分别从 0 到 1000，相对于选区计算。
3. **按文字找按钮。** 确保屏幕上能看到 Save note，启用「本地文字定位」，试试 `圈出“Save note”`。此功能需要安装 Tesseract 和英文语言包，并确保能从 PATH 找到 Tesseract。要识别中文，请另装简体中文语言包，启动前设置 `SKYDIVE_OCR_LANG=eng+chi_sim`。
4. **确认后再执行。** 关闭「只标注，不操作」，在测试文档里试试 `点击“Save note”`。先核对高亮目标，再点「确认执行」。本地指令也支持组合操作，例如 `点击“Enter title”；输入“旅行计划”`。

**随时接管。** 执行中移动鼠标即可暂停。等待确认时，在控制条外点击可接管。输入新指令纠正，或点「继续执行」。如果点击途中被打断，请重新下令。**一秒内按两次 Esc 退出桌面控制。** 停止无法撤销已经发出的输入。

**留意键盘焦点。** 选区限制截图、OCR 和指针目标。键盘输入由焦点窗口接收，可能在选区外。未框选时，桌面捕获范围是整个主屏。在 macOS 上，请按需授予辅助功能、录屏和麦克风权限，分别用于操作电脑、捕获屏幕和收音。

桌面打字、快捷键、拖动、双击、右击和 OCR 点击都需要确认。建议保持「允许普通单击免确认」关闭。按文字点击时，指针到位后还会检查一次。若控件消失、出现重名或移动超出容差，应用会取消点击。复核仍可能漏掉变化。

## 本地快捷指令与语音

「本地快捷指令」在控制桌面时默认开启。使用本地模式或选择 Realtime 以外的模型时，`向下滚动`、`新建标签页`、`圈出 500,500` 这类完全匹配的单步指令会在本机执行，无需请求模型。启用本地文字定位后，带引号的 `圈出“Save note”` 也可在本机处理。确认规则和只标注模式照常生效。

把指针移到选区里可滚动的页面上，按回车提交 `向下滚动`。完成后 **15 秒内**，下一句可以说 `再滚一点`，页面会沿原方向再滚一小段。在「设置」中关闭「本地快捷指令」，即可停用这项匹配和追问功能。模型模式下，未匹配的请求可能交给服务商处理。想全程离线，请选择「本地指令」。

**语音可选。** 在桌面应用中回到「练习画布」，选择「设置 → 下载语音包」。安装器会下载并校验约 134 MB 的[中英语音模型](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models)，需要 `curl` 和支持 bzip2 的 `tar`。点麦克风开始说话。「停止」只取消任务，结束收音请另点波形按钮。

关闭本地麦克风时会丢弃本轮音频流。识别模型在内存中最多保留 45 秒，方便快速再次开启。

「设置 → 鼠标速度」也影响本地语音判停。「快速」模式用 **320 毫秒**的停顿判断一句话是否结束，「适中」和「慢速」使用 **550 毫秒**。如果说话停顿时容易被断句，请切回「适中」。实际响应时间还取决于识别、模型推理和操作耗时。[测速方法与限制](docs/performance.md)

## 连接模型与管理隐私

1. 在「练习画布」打开「设置 → 模型连接」，选择 OpenAI 或「兼容服务」，填写密钥和模型 ID。代理还需填写 HTTPS 基础地址，只有本机回环地址允许使用 HTTP。可选的第二个模型与第一个共用服务地址和密钥。
2. 连接默认只在本次启动期间生效。若要下次继续使用，可在系统支持时勾选「使用系统加密存储」，再点「应用连接」。Mac 下次启动后可选择「解锁已保存的连接」。保存或解锁时，系统可能会请求访问应用的钥匙串项目。只在本次运行使用连接可不勾选。若此前已保存过连接，改为仅本次使用并应用后，会移除旧的已保存连接。
3. 在「输入方式」中选择模型，启用前核对服务地址和发送范围。文字请求失败时，应用不会自动切换到截图模型。

| 模式 | 发送给服务商的数据 |
| --- | --- |
| 本地指令 | 无模型请求。语音识别和可选的 OCR 都在本机运行。 |
| DeepSeek Flash（`deepseek-v4.1-flash`） | 指令、近期记录和本地 OCR 提取的文字与坐标，或练习画布的控件和文字。桌面操作需要 Tesseract。 |
| 其他模型 ID（Responses） | 指令、近期记录和每次决策时的截图。 |
| OpenAI Realtime | 发送指令，开启麦克风后持续传输音频，包括静音时段。只有检测到讲话或任务正在进行时才采样画面，等待确认时停止采样。此模式直连 OpenAI，尚未实测在线端点。 |

OCR 文字也可能包含敏感信息。请使用可信服务和测试数据，费用及数据留存取决于服务商。X11 输入文字会临时使用剪贴板，并尽量恢复原有纯文本。

展开任务摘要可查看耗时、动作数量和服务商上报的 token 用量。[任务报告](src/activity.mjs)仅保存在内存中，与近期对话分开。「重置记忆」清除近期对话。「清除连接」移除应用内保存的连接并恢复启动配置，环境变量中的密钥可能仍然生效。

## 两段 v0.2.0 桌面实录

[![从左侧报价表筛选供应商，在右侧填写采购理由并保存草稿](docs/media/quotes.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4)

**[读四份报价，跨窗口填写采购草稿 · 完整 MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/quotes.mp4)**

要买 8 套设备，含运费不超过 400 美元，两天内送达。单价最低的 Oak 需要三天。Open Skydive 用本地 OCR 读取报价表，把文字和位置交给 DeepSeek Flash，在另一扇窗口里填入 **Cedar、387 美元、两天到货**。8 × 45 美元加上 27 美元运费，刚好是 387 美元。这一次用了 19.92 秒，含等待确认的时间，任务报告记录了 8 个动作、8 次模型调用和服务商上报的 11,708 个 token。

[![语音选中上午场，填好标题后中断保存，改选晚场再保存](docs/media/agenda.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4)

**[说出时间，保存前接管并改期 · 带声音的 MP4](https://github.com/Valen-Team/open-skydive/releases/download/v0.2.0/agenda.mp4)**

本地识别到合成语音说 “Click morning slot”，选中上午场。接着用文字填入课程标题。确认保存前，鼠标在控制条外点击，中断第一次保存。新指令把课程改到晚场，最终只保存了晚场的《Practical Color Theory》。全程使用本地指令和 OCR。

两段录像使用隔离的 Linux X11 桌面和模拟数据，应用实际发送鼠标和键盘事件。[录制脚本](tools/demo-workflow.mjs)负责输入指令、代点确认、模拟接管并回读草稿，改期时还检查第一次保存没有写入数据。以上是成功的录制结果，试录中出现过漏读和算错的情况。[复现方法和限制](docs/testing.md)

## 从源码运行和构建

需要图形桌面、Node.js 22.12 以上版本和 npm。请保留 npm 的可选平台依赖。

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

用 `npm run demo` 体验浏览器画布，`npm run build:demo` 构建独立 HTML，`npm run voice:install` 安装本地语音包。如需从启动环境配置模型，请参考 [`.env.example`](.env.example)。不要把密钥提交到版本库或放入分发包。

用 `npm test` 跑单元测试，在图形桌面用 `npm run test:desktop` 测试桌面应用。浏览器测试先运行 `npx playwright-core install chromium`，再运行 `npm run test:ui`。`npm run test:x11` 和 `npm run benchmark:x11` 会发送真实输入，请只在**隔离的 Xvfb 显示器**上运行。[测试说明](docs/testing.md) · [语音和桌面测速](docs/performance.md)

[安装包构建脚本](tools/build-installers.mjs)需要指定目标平台和与 [package.json](package.json) 版本相同的 Electron 官方 ZIP。把 ZIP 放到项目根目录，选择下表中对应的命令。脚本会核对锁定的校验值，将安装包和 SHA-256 文件写入 `out/`。

| 构建环境 | 命令 |
| --- | --- |
| macOS，需 `codesign`、`pkgbuild` 和 `hdiutil` | `npm run package:installer -- darwin-arm64 electron-v45.7.0-darwin-arm64.zip` |
| Linux，需 `unzip` 和 NSIS（`makensis`） | `npm run package:installer -- win32-x64 electron-v45.7.0-win32-x64.zip` |
| Linux x64，需 `unzip` 和 `dpkg-deb` | `npm run package:installer -- linux-x64 electron-v45.7.0-linux-x64.zip` |
| Linux x64 便携包 | `npm run package:linux` |

跨平台构建时，请备好目标平台对应的 Koffi 和 Sherpa ONNX 包，版本与锁文件保持一致。将 `SKYDIVE_NATIVE_MODULES` 指向包含这些包的目录。在 ZIP 文件名后加 `--check` 可仅校验构建输入。[打包详情](docs/packaging.md)

[会话控制器](src/session.mjs)拒绝过期确认，把模型任务限制在 12 轮规划和 36 个动作内。[动作协议](src/actions.mjs)在执行前校验模型输出。Linux X11 已在隔离显示器上实测。macOS 和 Windows 的桌面控制仍属实验功能，有待真机验证。

<details>
<summary><b>早期录屏与测速</b></summary>

[语音换色与标注](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4) · [桌面操作](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4) · [OCR 圈选](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/ocr-guide.mp4) · [v0.1.0 测量方法和原始数据](docs/benchmark.md)

[![语音换色、文字改标题、圈出收藏按钮](docs/media/canvas.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/open-skydive.mp4)

[![X11 桌面上定位笔记、输入文字、标注保存按钮并接管](docs/media/desktop.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/desktop-live.mp4)

[![OCR 定位 Save note](docs/media/guide.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.1.0/ocr-guide.mp4)

![在独立窗口中圈出 Save note 按钮](docs/media/vision.jpg)

</details>

本项目参考 [OpenAI Skydive 的公开行为](https://openai.com/index/meet-skydive/)，使用 [REA](https://github.com/morluto/rea) 检查公开文件后独立实现，与 OpenAI 无隶属关系。[分析证据与实现边界](docs/observations.md)
