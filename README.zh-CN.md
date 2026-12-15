<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.svg">
    <img src="docs/media/wordmark.svg" width="420" alt="Open Skydive">
  </picture>
</p>

<p align="center"><strong>用语音或文字操作电脑，点一下鼠标就能接管。</strong><br>框选工作区，跨窗口填表。<br>点击和输入前，先核对目标。</p>

<p align="center">
  <a href="https://github.com/Valen-Team/open-skydive/releases/tag/v0.3.0"><img src="https://img.shields.io/badge/download-v0.3.0-3067ED?style=flat&amp;labelColor=1E232C" alt="Download v0.3.0"></a>
  <a href="#download"><img src="https://img.shields.io/badge/desktop-macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-3067ED?style=flat&amp;labelColor=1E232C" alt="macOS, Windows, Linux"></a>
  <a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive.html"><img src="https://img.shields.io/badge/offline-try%20the%20canvas-187967?style=flat&amp;labelColor=1E232C" alt="Offline practice canvas"></a>
</p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong><br>
  <a href="#download">下载</a> · <a href="#first-run">上手</a> · <a href="#workflows">演示</a> · <a href="#privacy">隐私</a> · <a href="docs/performance.md">测速</a> · <a href="#build">构建</a>
</p>

<p align="center">
  <a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-zh.mp4"><img src="docs/media/workshop-zh.gif" width="880" alt="语音选定上午场，临时增加的报名人数让场地不够用。鼠标接管后改到晚场。"></a>
  <br><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-zh.mp4"><strong>▶ 语音改期 · 26 秒</strong></a> ·
  <a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-zh.mp4">▶ 跨窗口比价 · 25 秒</a>
</p>

<a id="download"></a>

## 下载

想先试一句指令，可以直接打开离线画布。桌面包已包含运行环境，使用本地文字指令无需账号或密钥。

| 平台 | 下载 v0.3.0 | 安装和验证范围 |
| --- | --- | --- |
| macOS · Apple 芯片 | [DMG](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-mac-arm64.dmg) · [PKG](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-mac-arm64.pkg) | 将应用拖入「应用程序」或运行安装器，任选一种。应用只有临时签名，未经 Apple 公证。 |
| Windows · x64 | [EXE](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-windows-x64.exe) | 安装到当前用户目录。未签名，已检查包内容和模拟输入，尚未在 Windows 真机验证。 |
| Linux · x64 | [Debian / Ubuntu](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive_0.3.0_amd64.deb) · [便携版](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive-linux-x64.tar.gz) | 未签名。控制桌面需要 X11。Wayland 下可以使用练习画布。 |
| 浏览器 | [离线 HTML](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive.html) | 在本机打开，用文字指令修改一张海报，无需共享桌面。 |

[SHA-256 校验和](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/SHA256SUMS.txt) · [安装、权限与校验](docs/packaging.md) · [所有版本](https://github.com/Valen-Team/open-skydive/releases)

Mac 和 Windows 的桌面控制仍属实验功能。Mac 版已从安装包解出并验证练习画布与临时连接。若系统拦截下载或启动，请保留安全设置。

<a id="first-run"></a>

## 快速上手

| 试一试 | 指令 |
| --- | --- |
| 修改练习海报 | `换成日落，然后把标题改成 远山` |
| 圈出画布上的控件 | `圈出收藏按钮` |
| 在桌面上滚动页面 | 先说 `向下滚动`，15 秒内再说 `再滚一点` |

**随时接管。** 执行时移动鼠标即可暂停。等待确认时，点击控制条外的区域即可接管。**一秒内按两次 Esc** 退出桌面控制。停止无法撤销已发出的操作。

<details>
<summary><b>在测试文档中体验框选、圈选和确认点击</b></summary>

1. **在真实窗口画个圈。** 打开一份测试文档，选择「控制电脑 → 框选工作区」，框住主屏上的一块区域。保留「本地指令」，勾选「只标注，不操作」，开启主屏控制。试试 `圈出 500,500`，横纵坐标分别从 0 到 1000，相对于选区计算。
2. **按文字找按钮。** 确保屏幕上能看到 Save note，启用「本地文字定位」，试试 `圈出“Save note”`。此功能需要安装 Tesseract 和英文语言包，并确保能从 PATH 找到 Tesseract。要识别中文，请另装简体中文语言包，启动前设置 `SKYDIVE_OCR_LANG=eng+chi_sim`。
3. **确认后再执行。** 关闭「只标注，不操作」，在测试文档里试试 `点击“Save note”`。先核对高亮目标，再点「确认执行」。本地指令也支持组合操作，例如 `点击“Enter title”；输入“旅行计划”`。

**留意键盘焦点。** 选区限制截图、OCR 和指针目标。键盘输入由焦点窗口接收，可能在选区外。未框选时，桌面捕获范围是整个主屏。在 macOS 上，请按需授予辅助功能、录屏和麦克风权限，分别用于操作电脑、捕获屏幕和收音。

桌面打字、快捷键、拖动、双击、右击和 OCR 点击都需要确认。建议保持「允许普通单击免确认」关闭。按文字点击时，指针到位后还会检查一次。若控件消失、出现重名或移动超出容差，应用会取消点击。复核仍可能漏掉变化。

暂停后可输入新指令或点「继续执行」。如果点击途中被打断，请重新下令。

</details>

<a id="workflows"></a>

## 两段桌面实录

**保存前改期。** [开场视频](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-zh.mp4)中，合成语音选定上午场。报名人数从 10 人增至 18 人，原来的教室只有 12 个座位。鼠标点击打断保存，再用文字指令改到能容纳 30 人的晚场。脚本检查了第一次保存没有写入，最终只留下晚场记录。语音识别、文字定位和最后的圈选都在本机完成。

**跨窗口比价。** 要买 8 套设备，两个工作日内交付，含运费不超过 400 美元。单价最低的供应商来不及送达。本机 OCR 读取报价表，DeepSeek Flash 根据文字和位置填写另一个窗口中的采购草稿。录制脚本在保存前后独立核对结果。

[![从四份报价中选出符合预算和交期的供应商，在另一窗口核对并保存](docs/media/quotes-zh.gif)](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-zh.mp4)

**[观看 25 秒比价演示](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-zh.mp4)** · [比价完整桌面](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-full.mp4) · [改期完整桌面](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-full.mp4)

最终选择 **Cedar，含运费 387 美元**（8 × 45 + 27）。这次应用记录了 8 个动作、17.70 秒（含等待确认）和 10,303 个 token。其他运行结果可能不同。

两段视频均在隔离的 X11 桌面中录制，使用模拟数据和真实输入事件，由脚本确认操作。剪辑版放大了活动窗口与确认框，并配有步骤字幕。动图以两倍速预览。[复现和验证方法](docs/testing.md)

<a id="local"></a>

## 本地快捷指令与语音

「本地快捷指令」在控制桌面时默认开启。使用本地模式或选择 Realtime 以外的模型时，`向下滚动`、`新建标签页`、`圈出 500,500` 这类完全匹配的单步指令会在本机执行，无需请求模型。启用本地文字定位后，带引号的 `圈出“Save note”` 也可在本机处理。确认规则和只标注模式照常生效。

把指针移到选区里可滚动的页面上，按回车提交 `向下滚动`。完成后 **15 秒内**，下一句可以说 `再滚一点`，页面会沿原方向再滚一小段。在「设置」中关闭「本地快捷指令」，即可停用这项匹配和追问功能。模型模式下，未匹配的请求可能交给服务商处理。想全程离线，请选择「本地指令」。

**语音可选。** 在桌面应用中回到「练习画布」，选择「设置 → 下载语音包」。安装器会下载并校验约 134 MB 的[中英语音模型](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models)，需要 `curl` 和支持 bzip2 的 `tar`。点麦克风开始说话。「停止」只取消任务，结束收音请另点波形按钮。

关闭本地麦克风时会丢弃本轮音频流。识别模型在内存中最多保留 45 秒，方便快速再次开启。

「设置 → 鼠标速度」也影响本地语音判停。「快速」模式用 **320 毫秒**的停顿判断一句话是否结束，「适中」和「慢速」使用 **550 毫秒**。如果说话停顿时容易被断句，请切回「适中」。实际响应时间还取决于识别、模型推理和操作耗时。[测速方法与限制](docs/performance.md)

在同一 Linux X11 测试中，从批准到目标窗口收到点击的中位耗时从 **352.3 毫秒降至 58.8 毫秒**。两版各 12 次全部命中。这个数字不包含语音和模型耗时。6 段合成语音在快速模式下提前 150–300 毫秒完成转写，但两档都只有 2 段逐字正确。

<a id="privacy"></a>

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

<a id="build"></a>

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

<details>
<summary><b>三平台构建命令</b></summary>

| 构建环境 | 命令 |
| --- | --- |
| macOS，需 `codesign`、`pkgbuild` 和 `hdiutil` | `npm run package:installer -- darwin-arm64 electron-v45.7.0-darwin-arm64.zip` |
| Linux，需 `unzip` 和 NSIS（`makensis`） | `npm run package:installer -- win32-x64 electron-v45.7.0-win32-x64.zip` |
| Linux x64，需 `unzip` 和 `dpkg-deb` | `npm run package:installer -- linux-x64 electron-v45.7.0-linux-x64.zip` |
| Linux x64 便携包 | `npm run package:linux` |

跨平台构建时，请备好目标平台对应的 Koffi 和 Sherpa ONNX 包，版本与锁文件保持一致。将 `SKYDIVE_NATIVE_MODULES` 指向包含这些包的目录。在 ZIP 文件名后加 `--check` 可仅校验构建输入。[打包详情](docs/packaging.md)

[会话控制器](src/session.mjs)拒绝过期确认，把模型任务限制在 12 轮规划和 36 个动作内。[动作协议](src/actions.mjs)在执行前校验模型输出。Linux X11 已在隔离显示器上实测。macOS 和 Windows 的桌面控制仍属实验功能，有待真机验证。

</details>

[旧版演示](https://github.com/Valen-Team/open-skydive/releases/tag/v0.2.0) · [早期测速](docs/benchmark.md)

本项目参考 [OpenAI Skydive 的公开行为](https://openai.com/index/meet-skydive/)，使用 [REA](https://github.com/morluto/rea) 检查公开文件后独立实现，与 OpenAI 无隶属关系。[分析证据与实现边界](docs/observations.md)
