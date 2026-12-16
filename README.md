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

<p align="center"><b>Control your desktop as you speak.</b><br>Speak in English or Mandarin, or type a request. Speech recognition runs locally and you review each click.</p>

<p align="center"><b>English</b> · <a href="README.zh-CN.md">简体中文</a>　<a href="#download">Download</a> · <a href="#first-run">Try it</a> · <a href="#product-demo">Watch the demo</a> · <a href="#build">Run from source</a> · <a href="docs/getting-started.md">Setup guide</a> · <a href="#mcp">MCP</a></p>

<a id="product-demo"></a>
<p align="center">
  <a href="docs/media/open-skydive-demo-en.mp4?raw=true"><img src="docs/media/open-skydive-demo-en.gif" width="840" alt="Open Skydive demo preview: dual-brain click in Chrome Settings before speech ends, Rave mode in RIPPLE16, and mouse takeover pausing an action"></a>
  <br><a href="docs/media/open-skydive-demo-en.mp4?raw=true"><b>▶ Watch the 80-second demo with sound</b></a>
  <br><sub>Edited recordings with English captions, covering Chrome Settings, RIPPLE16, Excalidraw, Seats, LibreOffice Impress, JupyterLab and mouse takeover. Voice clips use synthetic commands and automated approvals. The poster edit uses scripted local commands.</sub>
</p>

<a id="download"></a>

## Download

**Open Skydive 0.4.1 preview** includes the desktop runtime. After installing, launch **Open Skydive → Open practice canvas** to try a task offline, with no API key or permissions prompt.

| Platform | Installer | First launch |
| --- | --- | --- |
| macOS · Apple silicon | [Download DMG](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.1/Open-Skydive-0.4.1-mac-arm64.dmg) | Open the disk image and drag **Open Skydive** to **Applications**. This build is not notarized. See the [macOS first-launch steps](docs/packaging.md#macos-first-launch) if Gatekeeper blocks it. |
| Windows · x64 | [Download EXE](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.1/Open-Skydive-0.4.1-windows-x64.exe) | Run the installer and open **Open Skydive** from Start. Windows may show a SmartScreen prompt for the unsigned installer. |
| Debian / Ubuntu · x64 | [Download DEB](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.1/open-skydive_0.4.1_amd64.deb) | Install the package and open **Open Skydive** from the applications menu. Desktop control requires X11. |

[All 0.4.1 downloads](https://github.com/Valen-Team/open-skydive/releases/tag/v0.4.1) · [SHA-256 checksums](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.1/SHA256SUMS.txt) · [Installation and troubleshooting](docs/packaging.md) · [Stable releases](https://github.com/Valen-Team/open-skydive/releases/latest)

<a id="first-run"></a>

## Try it in a minute

Open **♫ Moon Beat** from the installed practice canvas or [try the online canvas](https://valen-team.github.io/open-skydive/demo/). A [standalone HTML download](https://github.com/Valen-Team/open-skydive/releases/download/v0.4.1/open-skydive.html) works offline.

1. **Poster.** Paste the following into **♫ Moon Beat → Poster** and press **Enter**.

   ```text
   Make the poster butter yellow, change the date to August 24 and put the sticker on the record
   ```

   Check for the yellow background, **08.24** and the sticker on the record. **Export** saves an editable poster.
2. **Seats.** Open **Seats** and enter `Two seats near the front`. Then enter `Three seats in row C` and check that the selection moves from **A4–A5** to **C4–C6**.

[![First launch, a poster edit and a change to three seats](docs/media/first-run-en.jpg)](docs/media/first-run-en.mp4?raw=true)

[Watch the first-run demo](docs/media/first-run-en.mp4?raw=true) · Scripted typed commands in the packaged app.

<a id="local"></a>

### After installation, control your browser without a key

1. Download the [field guide](docs/field-guide.html?raw=true) and open it in a browser. On the desktop canvas choose **Control desktop → Select area** and drag around the page.
2. Choose **Local commands**, turn off **Guide only** and click **Enable desktop**.
3. Click the page to focus it. Enter `find then type "Sunset Ridge"` in the floating bar, press Enter and approve each step. Look for the departure time **17:40**.

<a id="workflows"></a>
<p align="center">
  <a href="docs/moon-beat/moon-beat.mp4?raw=true"><img src="docs/moon-beat/preview.gif" width="672" alt="Add drums and bass, edit a concert poster in Excalidraw and find three seats together"></a>
  <br><strong>MOON BEAT · Build a beat, edit the poster and make room for one more friend</strong>
  <br><a href="docs/moon-beat/moon-beat.mp4?raw=true"><b>▶ Watch with sound · 35 s</b></a> &nbsp;·&nbsp; <a href="docs/moon-beat/README.md">Full-length clips and samples</a>
  <br><sub>Edited desktop footage · Synthetic Mandarin commands for music and seating · Scripted poster edit</sub>
</p>

## Desktop tasks by voice

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/media/impress-voice.mp4?raw=true"><img src="docs/media/impress-voice.gif" width="440" alt="Edit slide titles, reorder photos and present the deck in LibreOffice Impress"></a>
      <br><a href="docs/media/impress-voice.mp4?raw=true"><strong>▶ Edit slides · 94 s</strong></a>
      <br><sub>17 commands · 37 actions</sub>
      <p>In Impress, dictate four titles, reorder the photos, save the deck and present all five slides.</p>
      <a href="docs/examples/Studio.pptx?raw=true">Original PPTX</a> · <a href="docs/examples/Chasing-light.pptx?raw=true">Edited deck</a>
    </td>
    <td width="50%" valign="top">
      <a href="docs/media/jupyter-voice.mp4?raw=true"><img src="docs/media/jupyter-voice.gif" width="440" alt="Run individual cells in JupyterLab and export two charts comparing Apple and Microsoft stock prices"></a>
      <br><a href="docs/media/jupyter-voice.mp4?raw=true"><strong>▶ Chart prices · 67 s</strong></a>
      <br><sub>7 commands · 21 actions</sub>
      <p>Run cells in JupyterLab and export two charts comparing 22 years of Apple and Microsoft stock prices.</p>
      <a href="docs/examples/Study.ipynb?raw=true">Notebook</a> · <a href="docs/examples/Report.html?raw=true">HTML report</a>
    </td>
  </tr>
</table>

Both demos run at original speed on Linux X11. Open Skydive transcribes synthetic English speech locally and finds menus with OCR. A script handles approval during recording. In daily use, you review each action.

[All 24 commands with timestamps](docs/examples/voice-commands.md) · [Reproduce both demos](docs/getting-started.md#demos)

<a id="build"></a>

## Run from source

Use a graphical desktop, Node.js 22.12+ and npm. Desktop control on macOS and Windows is experimental.

```sh
git clone https://github.com/Valen-Team/open-skydive.git
cd open-skydive
npm ci
npx install-electron
npm start
```

**To reproduce the Impress and JupyterLab demos**, open the practice canvas and choose **Control desktop → Local commands**. Enable **Find labels with local OCR**. Use the speech pack, English menus and Tesseract with English data. No API key is needed. [Follow the steps](docs/getting-started.md#demos)

**Use a vision model in 0.4.1 or from source**

1. **Choose a mode.** Start with **Single** and enter your DeepSeek API key. By default, **Dual** also shares workspace screenshots and transcripts with Valen to check intent, click targets and results.
2. **Choose what to share.** Close private windows first. **Allow screenshots and desktop control** shares the entire primary display. To share less, configure your connection under **More settings** first, then select an area.
3. **Give a command.** Type directly, or download the 134 MB speech pack and click the microphone. Focus the target window. Try `Circle the search box` first.

**Pause or exit.** Review the target before each click. Keystrokes go to the focused window. Move the pointer to pause. Press **Esc** once to interrupt or twice within a second to exit desktop control.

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
    <td align="center"><a href="https://github.com/caseclose"><img src="https://github.com/caseclose.png?size=128" width="64" height="64" alt="caseclose"><br><sub><b>caseclose</b></sub></a></td>
    <td align="center"><a href="https://github.com/qiaowoo"><img src="https://github.com/qiaowoo.png?size=128" width="64" height="64" alt="qiaowoo"><br><sub><b>qiaowoo</b></sub></a></td>
    <td align="center"><a href="https://github.com/cbbtoagi"><img src="https://github.com/cbbtoagi.png?size=128" width="64" height="64" alt="cbbtoagi"><br><sub><b>cbbtoagi</b></sub></a></td>
  </tr>
</table>
