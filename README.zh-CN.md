<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.svg">
    <img src="docs/media/wordmark.svg" width="390" alt="Open Skydive">
  </picture>
</p>

<p align="center"><strong>开源、跨平台的 OpenAI Skydive 替代实现。</strong><br>支持 macOS、Windows 与 Linux，用语音或文字控制桌面并实时画圈标注——内置中英文离线语音、本地快捷指令与点击前可视化确认。</p>

<p align="center">
  <a href="https://valen-team.github.io/open-skydive/demo/"><img src="https://img.shields.io/badge/在线试玩-零下载打开-00866F?style=flat&amp;labelColor=1E232C" alt="零下载一键在线试玩"></a>
  <a href="https://github.com/Valen-Team/open-skydive/releases"><img src="https://img.shields.io/github/v/release/Valen-Team/open-skydive?style=flat&amp;color=3964FE&amp;labelColor=1E232C" alt="最新版本"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-3964FE?style=flat&amp;labelColor=1E232C" alt="macOS、Windows、Linux"></a>
  <a href="#privacy"><img src="https://img.shields.io/badge/Models-DeepSeek%20%7C%20Gemini%20Live%20%7C%20OpenAI%20%7C%20Offline-3964FE?style=flat&amp;labelColor=1E232C" alt="支持模型"></a>
  <a href="#local"><img src="https://img.shields.io/badge/Local_ASR-中英离线语音-00866F?style=flat&amp;labelColor=1E232C" alt="中英离线语音识别"></a>
  <a href="https://discord.gg/TcVX8ks7bw"><img src="https://img.shields.io/badge/Discord-Valen_Team-3964FE?style=flat&amp;logo=discord&amp;logoColor=white&amp;labelColor=1E232C" alt="Discord"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-555555?style=flat&amp;labelColor=1E232C" alt="Apache 2.0 协议"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b><br>
  <a href="https://valen-team.github.io/open-skydive/demo/">在线试玩</a> · <a href="https://valen-team.github.io/zh-Hans/open-skydive/">文档</a> · <a href="#why-open-skydive">特性对比</a> · <a href="#first-run">快速上手</a> · <a href="#workflows">桌面实录</a> · <a href="#download">下载</a> · <a href="#privacy">模型与隐私</a> · <a href="#build">构建</a>
</p>

<p align="center">
  Valen Team 的更多项目：<a href="https://github.com/Valen-Team/Valen/blob/main/README_zh.md">Valen-Decision</a>，多模态 System One 决策模型 · <a href="https://github.com/Valen-Team/Roller/blob/main/README_zh-CN.md">Roller</a>，面向多模型、多 Harness 的 Agent 轨迹采集框架
</p>

<p align="center">
  <a href="docs/moon-beat/moon-beat.mp4?raw=true"><img src="docs/moon-beat/preview.gif" width="720" alt="语音打开电音模式，在 Excalidraw 里改海报，再换成三个连座"></a>
  <br><strong>MOON BEAT · 语音编曲加鼓点、在 Excalidraw 改海报，再给临时加入的朋友换三个连座</strong>
  <br><a href="docs/moon-beat/moon-beat.mp4?raw=true">▶ 开声音看合辑（35 秒）</a> &nbsp;·&nbsp; 原速实录：<a href="docs/moon-beat/music.mp4?raw=true">语音编曲</a> · <a href="docs/moon-beat/editor.mp4?raw=true">海报改稿</a> · <a href="docs/moon-beat/seats.mp4?raw=true">模拟选座</a> &nbsp;·&nbsp; <a href="docs/moon-beat/README.md#zh">复现素材</a>
</p>

<a id="why-open-skydive"></a>

## 为什么选择 Open Skydive

- **跨平台开源，无订阅与地区门槛**：采用 Apache 2.0 协议，支持 macOS、Windows 和 Linux，无需 ChatGPT Pro 订阅，无地区限制。
- **自带模型或纯本地离线**：滚动、查找、切标签页、圈出文字等日常指令**零模型调用**在本机直接执行；需要视觉规划时，原生支持 **DeepSeek 视觉 / Flash**、**Gemini Live**、**OpenAI Realtime** 及任意 OpenAI 兼容接口。
- **开箱支持中英文离线语音与 OCR**：可选下载约 134 MB 的 [Sherpa-ONNX 中英文语音包](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models)，配合本地 Tesseract OCR 按文字定位控件。
- **「只标注，不操作」画圈教学模式**：在桌面透明覆盖层直接画圈、画箭头和标注解说，完全不触发点击——适合操作演示、界面教学与演练。
- **默认人工复核，随时抢回控制权**：点击、输入、快捷键和拖动前先高亮目标供确认；执行中只要**移动鼠标**即可立刻接管，1 秒内按两次 `Esc` 立即退出桌面控制。

| 能力维度 | OpenAI Skydive | Open Skydive |
| --- | --- | --- |
| 开源协议 | 闭源商业功能 | **Apache 2.0 开源** |
| 支持平台 | 仅 macOS | **macOS、Windows、Linux (X11)** |
| 使用门槛 | ChatGPT Pro / Business Premium，部分地区受限 | **免费自托管，全球与国内均可使用** |
| 模型选择 | 仅限 OpenAI | **DeepSeek、Gemini Live、OpenAI、任意兼容接口或纯离线** |
| 本地快捷指令与 OCR | 依赖云端 | **本机直跑常用指令 + 本地 Tesseract OCR（零模型调用）** |
| 离线语音识别 | 云端流式 | **本机中英文离线识别（Sherpa-ONNX）或 Realtime 实时音频** |
| 只标注教学模式 | 支持 | **支持（穿透覆盖层画圈标注，阻断所有点击）** |
| 点击审批与随时接管 | 支持打断 / 接管 | **逐项高亮复核 + 动鼠标即接管 + 连按两次 `Esc` 退出** |

## 工作流程

```mermaid
flowchart LR
    I["语音（Sherpa-ONNX / Realtime）<br/>或文字指令"] --> R{"命中本地快捷指令<br/>或引号 OCR？"}
    R -->|"是（零模型调用）"| G["桌面高亮覆盖层<br/>与操作确认门控"]
    R -->|"否"| P["模型规划<br/>DeepSeek · Gemini Live · OpenAI"]
    S["框选屏幕区域<br/>+ 可选本地 OCR"] --> P
    P --> G
    G -->|"只标注模式"| O["仅画圈、箭头与标签<br/>（不触发点击）"]
    G -->|"确认执行"| E["桌面执行驱动<br/>macOS · Windows · X11"]
    U["用户：移动鼠标或连按两次 Esc"] -.->|"立即接管 / 停止"| E
```

<a id="first-run"></a>

## 快速上手

### 方式一：从源码运行最新 `0.4.0` 预览版（推荐）

需要图形桌面环境、Node.js 22.12+ 与 npm：

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

可选：运行 `npm run voice:install` 安装中英文离线语音包（约 134 MB），或运行 `npm run demo` 直接在浏览器打开本地练习画布。

### 方式二：零下载一键在线试玩

直接点击打开 **[在线交互画布](https://valen-team.github.io/open-skydive/demo/)**（也可下载单文件 [`docs/open-skydive.html`](docs/open-skydive.html) 本地打开），点 **运行示例**。画布会自动切换日落配色、把标题改为 *Golden Hour* 并圈出收藏按钮——全程在浏览器运行，无需下载、账号、密钥或桌面权限。

### 方式三：直接下载 `v0.3.0` 桌面安装包

macOS、Windows 与 Linux 安装包见下方[下载](#download)表。

### 上手三步体验

1. **只画圈，不点击**：在桌面版点 **试试桌面标注**，框选主屏区域并确认开启「只标注，不操作」，输入 `圈出 500,500 中心`。
2. **带确认地控制浏览器**：用浏览器打开[演示用徒步手册](docs/field-guide-zh.html)，选择 **控制电脑** 与「本地指令」，关闭只标注，输入 `查找，然后输入“日落山脊”`，逐项核对后再确认执行。开启「本地文字定位」（需安装 Tesseract）还可本机执行 `圈出“17:40”`。
3. **随时接管**：执行中移动鼠标即可暂停接管，等待确认时点控制条外即可取消，1 秒内按两次 **Esc** 退出桌面控制。

<a id="workflows"></a>

## 更多桌面实录

<p align="center">
  <a href="docs/media/chromium-search-zh.mp4"><img src="assets/chromium-search-zh.gif" width="920" alt="在 Chromium 里查找“日落山脊”，再圈出集合时间 17:40"></a>
  <br><strong>在 Chromium 里查找“日落山脊”，再圈出集合时间 17:40</strong>
  <br><a href="docs/media/chromium-search-zh.mp4">▶ 看原速实录（10 秒）</a> &nbsp;·&nbsp; 本地指令 · 两次确认 · 零模型调用
</p>

<table>
  <tr>
    <td width="50%" valign="top"><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-zh.mp4"><img src="docs/media/quotes-zh.gif" width="440" alt="在两个窗口之间比价填表"></a><br><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-zh.mp4"><strong>▶ 跨窗口比价填表（25 秒）</strong></a><br>8 套设备、预算 400 美元、两天内到货。结合本地 OCR 与 DeepSeek 核对四家报价，选出含运费 387 美元的 Cedar 并填写采购草稿。</td>
    <td width="50%" valign="top"><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-zh.mp4"><img src="docs/media/workshop-zh.gif" width="440" alt="保存前打断改期"></a><br><a href="https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-zh.mp4"><strong>▶ 保存前打断并改期（26 秒）</strong></a><br>语音选好上午场后临时多出六位参加者，中途打断保存并直接改选 30 人晚场。</td>
  </tr>
</table>

以上实录录自隔离的 Linux X11 桌面示例页面（表格内为 2 倍速预览，点击可看原速完整视频）。
[浏览器录制脚本](tools/demo-native.mjs) · [原始比价录像](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/quotes-full.mp4) · [原始改期录像](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/workshop-full.mp4) · [核验方法](docs/testing.md)

<a id="download"></a>

## 下载

仓库源码和练习画布为 **0.4.0 预览版**（新增一键示例、**Gemini Live** 与 **DeepSeek 视觉**）。下表提供已发布的 **v0.3.0** 预构建安装包；如需体验最新 `0.4.0` 功能，请[从源码运行](#first-run)。

| 平台 | v0.3.0 安装包 | 说明 |
| --- | --- | --- |
| macOS · Apple 芯片 | [DMG](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-mac-arm64.dmg) · [PKG](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-mac-arm64.pkg) | 拖入「应用程序」或运行 PKG，任选一种。使用临时签名，未经 Apple 公证。 |
| Windows · x64 | [EXE](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/Open-Skydive-0.3.0-windows-x64.exe) | 安装到当前用户目录，未签名，已完成包内容与模拟输入检查。 |
| Linux · x64 | [Debian / Ubuntu (.deb)](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive_0.3.0_amd64.deb) · [便携版 (.tar.gz)](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/open-skydive-linux-x64.tar.gz) | 桌面控制需在 X11 下运行；Wayland 环境可使用练习画布。 |

[SHA-256 校验和](https://github.com/Valen-Team/open-skydive/releases/download/v0.3.0/SHA256SUMS.txt) · [安装、权限与校验](docs/packaging.md) · [所有版本](https://github.com/Valen-Team/open-skydive/releases)

<a id="local"></a>

## 本地加速与实测

| 场景 | 优化内容 | 实测数据（Linux X11） |
| --- | --- | --- |
| 快速单击 | 缩短 X11 普通单击等待，保留位置核验 | 确认到点击中位数 **59.1 → 25.9 毫秒**，两组均 12/12 命中 |
| 画面未变时复用 OCR | 重新截屏，仅图像完全一致时复用短时 OCR 结果 | 首次识别 **278.7 毫秒** vs 复用 **0.09 毫秒**（不含截图） |
| 高频日常指令 | 如 `请向下滚动`、`在本页查找`、`切换到下一个标签页` | 本机快捷路径**零模型调用**，按键仍保留确认 |

点击耗时仅统计确认后的派发阶段（不含语音、模型推理与人工确认）。[原始数据与复测步骤](docs/performance.md)

<details>
<summary><b>本地快捷指令、中英离线语音与鼠标速度</b></summary>

「本地快捷指令」在控制桌面时默认开启。本地模式或非 Realtime 模型下，`向下滚动`、`新建标签页`、`圈出 500,500` 等单步指令直接在本机执行；开启本地文字定位后，带引号的 `圈出“Save note”` 也可在本机处理。

提交 `向下滚动` 后 **15 秒内**，继续发送 `再滚一点` 会沿原方向再滚一小段。想全程离线，在输入方式中选择「本地指令」。

**语音包可选。** 在桌面版「练习画布」中点「设置 → 下载语音包」（或执行 `npm run voice:install`），即可下载并校验约 134 MB 的[中英文 Sherpa-ONNX 语音模型](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models)（需要 `curl` 和支持 bzip2 的 `tar`）。关闭麦克风后识别器会在内存中热保留最多 45 秒。

「设置 → 鼠标速度」同时控制本地语音判停阈值：**快速**为 320 毫秒，**适中**和**慢速**为 550 毫秒。[测速方法与限制](docs/performance.md)

</details>

<details>
<summary><b>分步演示：框选工作区、本地文字定位与确认点击</b></summary>

1. **在真实窗口画圈**：打开测试文档，选「控制电脑 → 框选工作区」框住主屏区域。保留「本地指令」并勾选「只标注，不操作」，试试 `圈出 500,500`（选区内坐标范围 0–1000）。
2. **按文字找控件**：开启「本地文字定位」（需在 `PATH` 中安装 Tesseract 及语言包；识别中文需安装简体中文数据并在启动前设置 `SKYDIVE_OCR_LANG=eng+chi_sim`），试试 `圈出“Save note”`。
3. **确认后点击或串联指令**：关闭「只标注，不操作」，试试 `点击“Save note”` 或 `点击“Enter title”；输入“旅行计划”`，核对高亮目标后再点「确认执行」。

**权限与焦点说明**：选区限制截图、OCR 和指针目标，键盘输入发往当前焦点窗口。macOS 请按需授予辅助功能、录屏和麦克风权限。打字、快捷键、拖动、双击、右击和 OCR 点击默认均需确认，OCR 点击在指针到位后还会复核目标唯一性。

</details>

<a id="privacy"></a>

## 连接模型与隐私边界

1. 在桌面版点 **连接模型**。**Gemini Live** 与 **DeepSeek 视觉**只需填写对应 API Key；OpenAI 或兼容服务可配置模型 ID 和 Base URL。
2. 连接默认仅本次运行有效；在系统支持时可勾选「使用系统加密存储」写入系统钥匙串。
3. 在「输入方式」中切换模型。文字/OCR 请求失败时不会自动降级为截图模型。

| 模式 | 发送给服务商的数据 |
| --- | --- |
| 本地指令 | 无模型请求。可选 OCR 与本地语音完全在本机运行。 |
| Gemini Live（实验） | 向 Google 发送任务信息与画面。开启麦克风后在本机检测讲话，发送语音及前后短暂环境声。桌面单击必须确认。 |
| DeepSeek 视觉（`deepseek-flash`） | 向 DeepSeek 发送截图、指令和近期动作，语音在本机转写。 |
| DeepSeek Flash（`deepseek-v4.1-flash`） | 发送指令、近期记录及本地 OCR 提取的文字与坐标（桌面操作需 Tesseract）。 |
| 其他模型 ID（Responses） | 指令、近期记录和每次决策时的截图。 |
| OpenAI Realtime | 开启麦克风时持续传输音频，讲话或任务进行中采样画面，等待确认时暂停采样。 |

展开任务摘要可查看耗时、动作数与 token 用量（[内存报告](src/activity.mjs)）。「重置记忆」清除近期对话，「清除连接」移除已保存凭据。

<a id="build"></a>

## 构建、测试与打包

```sh
npm run demo          # 启动浏览器练习画布
npm run build:demo    # 构建单文件离线 HTML 画布
npm run voice:install # 下载中英文 Sherpa-ONNX 语音包
npm test              # 运行单元测试
```

图形桌面可执行 `npm run test:desktop`，浏览器测试先执行 `npx playwright-core install chromium` 再运行 `npm run test:ui`。`npm run test:x11` 与 `npm run benchmark:x11` 会发送真实输入，请只在**隔离的 Xvfb 显示器**运行。环境变量示例见 [`.env.example`](.env.example)。[测试说明](docs/testing.md) · [测速文档](docs/performance.md)

<details>
<summary><b>三平台安装包构建命令</b></summary>

[安装包构建脚本](tools/build-installers.mjs)需要指定目标平台和与 [package.json](package.json) 一致的 Electron 官方 ZIP，校验 SHA-256 后输出到 `out/`：

| 构建环境 | 命令 |
| --- | --- |
| macOS（`codesign`、`pkgbuild`、`hdiutil`） | `npm run package:installer -- darwin-arm64 electron-v45.7.0-darwin-arm64.zip` |
| Linux（`unzip`、NSIS `makensis`） | `npm run package:installer -- win32-x64 electron-v45.7.0-win32-x64.zip` |
| Linux x64（`unzip`、`dpkg-deb`） | `npm run package:installer -- linux-x64 electron-v45.7.0-linux-x64.zip` |
| Linux x64 便携包 | `npm run package:linux` |

跨平台构建通过 `SKYDIVE_NATIVE_MODULES` 指定目标平台的 Koffi 与 Sherpa-ONNX 模块，追加 `--check` 可仅校验输入。[打包详情](docs/packaging.md)

[会话控制器](src/session.mjs)拒绝过期确认并将模型任务限制在 12 轮规划与 36 个动作内，[动作协议](src/actions.mjs)在执行前校验模型输出。

</details>

[旧版演示（v0.2.0）](https://github.com/Valen-Team/open-skydive/releases/tag/v0.2.0) · [早期测速](docs/benchmark.md)

## 参与贡献与开源协议

Open Skydive 基于 [Apache License 2.0](LICENSE) 开源。欢迎提交 Issue、PR 或平台测试反馈，也可以加入 [Valen Team Discord](https://discord.gg/TcVX8ks7bw) 交流。

## Valen Team 的更多项目

Open Skydive 是 [Valen Team · 万澜](https://github.com/Valen-Team)的开源项目之一，组织聚焦快速决策模型、递归自我改进（RSI）与 Agent 智能体。

- **[Valen-Decision](https://github.com/Valen-Team/Valen/blob/main/README_zh.md)**（[arXiv:2612.19976](https://arxiv.org/abs/2612.19976) · [HF Paper](https://huggingface.co/papers/2612.19976) · [文档](https://valen-team.github.io/zh-Hans/docs/)）：0.8B 至 27B 多模态 System One 决策模型，一次前向输出结构化概率与目标框。
- **[Roller](https://github.com/Valen-Team/Roller/blob/main/README_zh-CN.md)**（[arXiv:2611.40591](https://arxiv.org/abs/2611.40591) · [HF Paper](https://huggingface.co/papers/2611.40591) · [文档](https://valen-team.github.io/zh-Hans/roller/)）：面向多模型、多 Harness 的可复现 Agent 轨迹采集、Benchmark 评分与 SFT 导出框架。

本项目受 [OpenAI Skydive](https://openai.com/index/meet-skydive/) 公开行为启发，使用 [REA](https://github.com/morluto/rea) 检查公开产物后独立开源实现，与 OpenAI 无隶属关系。详见[分析证据与实现边界](docs/observations.md)。
