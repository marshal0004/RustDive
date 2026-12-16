<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.svg">
    <img src="docs/media/wordmark.svg" width="390" alt="Open Skydive">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/Valen-Team/open-skydive/releases/latest"><img src="https://img.shields.io/github/v/release/Valen-Team/open-skydive?style=flat&amp;color=3964FE&amp;labelColor=1E232C" alt="Latest release"></a>
  <a href="#download"><img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20Windows%20%7C%20Linux-3964FE?style=flat&amp;labelColor=1E232C" alt="macOS, Windows and Linux"></a>
  <a href="https://github.com/Valen-Team/open-skydive/actions/workflows/ci.yml"><img src="https://github.com/Valen-Team/open-skydive/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-555555?style=flat&amp;labelColor=1E232C" alt="Apache 2.0"></a>
</p>

<p align="center"><b>Control your desktop as you speak.</b><br>Type a request or speak in English or Mandarin. Speech recognition runs locally.<br>A vision model finds the controls and you review each click.</p>

<p align="center"><b>English</b> · <a href="README.zh-CN.md">简体中文</a>　<a href="#first-run">Start here</a> · <a href="#download">Download</a> · <a href="#build">Run from source</a> · <a href="docs/getting-started.md">Setup guide</a> · <a href="#mcp">MCP</a></p>

<a id="workflows"></a>
<p align="center">
  <a href="docs/media/impress-voice.mp4?raw=true"><img src="docs/media/desktop-tasks.gif" width="760" alt="Open Skydive edits and reorders a photo presentation in Impress, then dictates a variable name and exports a two-chart report in JupyterLab"></a>
  <br><sub>Silent GIF preview · Choose a recording below to hear every voice command</sub>
</p>

| Watch at original speed | What happens | Try it |
| --- | --- | --- |
| [▶ PPTX in Impress · 94 s](docs/media/impress-voice.mp4?raw=true) | 17 voice commands, 37 actions. Rewrite four titles, reorder the photos, save the deck and present it. | [Original](docs/examples/Studio.pptx?raw=true) · [Edited](docs/examples/Chasing-light.pptx?raw=true) |
| [▶ JupyterLab · 67 s](docs/media/jupyter-voice.mp4?raw=true) | 7 voice commands, 21 actions. Dictate a title and variable name, run individual cells and export a 22-year report with two charts. | [Notebook](docs/examples/Study.ipynb?raw=true) · [Report](docs/examples/Report.html?raw=true) |
| [▶ Calc · 26 s](docs/media/calc-averages.mp4?raw=true) | Use three Mandarin voice commands to enter two formulas and average 12 benchmark timings. | [Workbook](docs/examples/browser-timings.xlsx?raw=true) |

Recorded on Linux X11. Impress and JupyterLab use local English speech recognition for every command and OCR to find menus. Calc uses Mandarin and DeepSeek in Single mode. Speech is synthetic. A script checks and approves actions during recording. In daily use, you review them yourself.

[24 timestamped voice commands](docs/examples/voice-commands.md) · [Reproduce the demos](docs/getting-started.md#demos) · [Benchmark data](docs/benchmarks/native-browser.json)

<a id="first-run"></a>

## First task · edit a poster

1. Open the [online canvas](https://valen-team.github.io/open-skydive/demo/) or [download the offline HTML](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/open-skydive.html). No account, API key, speech pack or desktop permissions needed.
2. Choose **♫ Moon Beat → Poster**, paste this request and press **Enter**.

   ```text
   Make the poster butter yellow, move the date to August 24, and put the sticker on the record
   ```

3. Look for the yellow background, **08.24** and the sticker on the record. Choose **Export** to save an editable copy. [Watch the 13-second recording](docs/moon-beat/one-sentence.mp4?raw=true)

The canvas stays inside the page. To work in other windows, install the desktop app or run the current source.

<a id="download"></a>

## Download

**The v0.4.0 installers** open on the practice canvas. For Single, Dual and actions that start while you speak, [run the current source](#build).

| Platform | Get v0.4.0 | What to expect |
| --- | --- | --- |
| macOS · Apple silicon | [DMG](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-mac-arm64.dmg) · [PKG](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-mac-arm64.pkg) | Drag the app into Applications or use the package installer. Ad hoc app signature only. No Apple notarization. |
| Windows · x64 | [EXE](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-windows-x64.exe) | Installs for the current user. Unsigned. Archive and x64 binaries checked. Installation and control have not been tested on Windows. |
| Linux · x64 | [Debian / Ubuntu](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/open-skydive_0.4.0_amd64.deb) · [Portable](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/open-skydive-linux-x64.tar.gz) | Unsigned. Use X11 for desktop control. On Wayland, use the practice canvas. |

[SHA-256 checksums](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.0/SHA256SUMS.txt) · [Installation, signatures and test coverage](docs/packaging.md) · [Other releases](https://github.com/Valen-Team/open-skydive/releases)

<a id="local"></a>

### After installation, control your browser without a key

1. Download the [field guide](docs/field-guide.html?raw=true) and open it in a browser. On the desktop canvas choose **Control desktop → Select area** and drag around the page.
2. Choose **Local commands**, turn off **Guide only** and click **Enable desktop**.
3. Click the page to focus it. Enter `find then type "Sunset Ridge"` in the floating bar, press Enter and approve each step. Look for the departure time **17:40**.

<a id="build"></a>

## Run the version in the videos

Use a graphical desktop, Node.js 22.12+ and npm. Desktop control on macOS and Windows is experimental.

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

1. **Choose a mode.** Start with **Single** and enter your DeepSeek API key. **Dual** sends an extra request to the same model to check each click. This can add latency and cost.
2. **Choose what to share.** Close private windows first. **Allow screenshots and desktop control** shares the entire primary display. To share less, configure your connection under **More settings** first, then select an area.
3. **Give a command.** Type directly, or download the 134 MB speech pack and click the microphone. Focus the target window. Try `Circle the search box` first.

**Pause or exit.** Review the target before each click. Keystrokes go to the focused window. Move the pointer to pause. On the current build, press **Esc** once to interrupt or twice within a second to exit desktop control.

<a id="privacy"></a>

**Data and costs.** Vision providers receive screenshots, instructions, transcript fragments and recent actions. API usage may incur charges. With early location enabled, opening the mic sends DeepSeek a screenshot of your primary display. [Setup and troubleshooting](docs/getting-started.md) · [Environment variables](.env.example)

<a id="mcp"></a>

## Development and integrations

- [Connect Claude Code, Codex or Cursor over MCP](docs/mcp.md) · [Testing](docs/testing.md) · [Performance](docs/performance.md) · [Build installers](docs/packaging.md#build-from-source)
- [Documentation](https://valen-team.github.io/open-skydive/) · [Hugging Face](https://huggingface.co/spaces/Valen-Team/Open-Skydive) · [Valen-Decision](https://github.com/Valen-Team/Valen) · [Roller](https://github.com/Valen-Team/Roller)

Open Skydive is an independent, open-source alternative to [OpenAI Skydive](https://openai.com/index/meet-skydive/) by [Valen Team](https://github.com/Valen-Team). It has no affiliation with OpenAI. [Technical observations](docs/observations.md) · [Apache 2.0 license](LICENSE)

## Community

### Join the WeChat group

Scan the code to join the **Open Skydive WeChat group**. Share a desktop task you completed by voice, trade tips or tell us what you’d like to see next.

<p align="center">
  <a href="docs/media/wechat-group.png"><img src="docs/media/wechat-group-compact.svg" width="172" height="172" alt="Scan with WeChat to join the Open Skydive group"></a>
  <br><sub>Scan before December 22, 2026. If the code has expired, please let us know in <a href="https://github.com/Valen-Team/open-skydive/issues">Issues</a>.</sub>
</p>

### Contributors

Thanks to everyone who writes code, improves the docs and tests desktop workflows. [View all contributors](https://github.com/Valen-Team/open-skydive/graphs/contributors)

<table>
  <tr>
    <td align="center"><a href="https://github.com/Liuziyu77"><img src="https://github.com/Liuziyu77.png?size=128" width="64" height="64" alt="Liuziyu77"><br><sub><b>Liuziyu77</b></sub></a></td>
    <td align="center"><a href="https://github.com/SYuan03"><img src="https://github.com/SYuan03.png?size=128" width="64" height="64" alt="SYuan03"><br><sub><b>SYuan03</b></sub></a></td>
    <td align="center"><a href="https://github.com/yuhangzang"><img src="https://github.com/yuhangzang.png?size=128" width="64" height="64" alt="yuhangzang"><br><sub><b>yuhangzang</b></sub></a></td>
  </tr>
</table>
