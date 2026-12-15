# MOON BEAT

[简体中文](#zh) · [35-second cut with sound](moon-beat.mp4?raw=true) · [Open Skydive](../../README.md)

The show starts with one melody. Ask for drums and bass, move the show to August 24, then swap two front-row seats for three together. The short cut trims pauses and zooms in on changes. The individual clips keep the original timing.

| Full-speed recording | Try it yourself |
| --- | --- |
| [Build a beat · 20.8 s](music.mp4?raw=true) | Download [RIPPLE16](instrument.html) and open it in a browser. Click **Drums**, **Bass**, then **Rave**. The first click may also start audio. |
| [Edit the poster · 12.8 s](editor.mp4?raw=true) | Open the [original](before.excalidraw) and [edited scene](after.excalidraw) in Excalidraw. Compare the background, the date and the position of the sticker with the [exported poster](poster.png). |
| [Change seats · 23.3 s](seats.mp4?raw=true) | Download the [sample seating plan](seats.html). Select A4 and A5. Clear the selection, then choose C4 through C6. The page cannot place an order. |

### What drove the desktop

We recorded [Open Skydive 6bc1da7](https://github.com/Valen-Team/open-skydive/commit/6bc1da741c70a5cb0e015bcdea4fea9db91d6f73) on isolated Linux X11 desktops. The two HTML samples run offline. For the music and seating clips, a script played synthetic Mandarin through a virtual microphone. The app transcribed it locally and sent screenshots and instructions to DeepSeek Flash to choose where to click. We checked actual page events. Earlier takes included repeated clicks and a false report of success.

For the poster, a script submitted local commands and approved four actions in the app. Open Skydive interacted with Excalidraw 0.17.6 in Chromium. We enabled automatic approval for ordinary clicks in the isolated demos. Captions follow the intended words, including where speech recognition returned a homophone. We rendered the music from the instrument's recorded switch events and mixed sound effects into the clips.

<a id="zh"></a>

## 夜航音乐现场

[35 秒有声合辑](moon-beat.mp4?raw=true) · [返回中文首页](../../README.zh-CN.md)

先给旋律加上架子鼓和贝斯，再把海报上的演出日期改到 8 月 24 日。临时多来一位朋友，前排的两个座位也得换了。合辑压缩了等待时间，加入了局部特写。下面三段保留了原速。

| 原速实录 | 自己试试 |
| --- | --- |
| [语音编曲 · 20.8 秒](music.mp4?raw=true) | 下载 [RIPPLE16](instrument.html)，用浏览器打开，依次点 **Drums**、**Bass** 和 **Rave**。有些浏览器要点一下才会出声。 |
| [海报改稿 · 12.8 秒](editor.mp4?raw=true) | 用 Excalidraw 打开[原稿](before.excalidraw)和[改稿](after.excalidraw)，对照[导出的海报](poster.png)看看底色、日期和贴纸的位置。 |
| [临时换座 · 23.3 秒](seats.mp4?raw=true) | 下载[模拟选座页](seats.html)，先选 A4 和 A5，点「清空已选」，再选 C4、C5、C6。演示页面无法下单。 |

### 录制说明

三段都使用 [Open Skydive 6bc1da7](https://github.com/Valen-Team/open-skydive/commit/6bc1da741c70a5cb0e015bcdea4fea9db91d6f73)，在隔离的 Linux X11 桌面录制。两个示例网页可以离线打开。录制编曲和选座时，脚本通过虚拟麦克风播放合成中文口令，应用在本地转写，再把截图和指令发给 DeepSeek Flash 判断点击位置。试录时出现过重复点击和误报完成，成片已核对页面的实际点击记录。

海报片段使用 Chromium 中的 Excalidraw 0.17.6。脚本提交本地指令并在应用里确认四次操作。隔离演示环境开启了普通单击免确认。字幕按原口令书写，语音转写中有个别同音字。音乐根据乐器的实际开关记录重新渲染，后期加入了音效。
