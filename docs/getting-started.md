# Your first session with Open Skydive

[简体中文](getting-started.zh-CN.md) · [Download the app](../README.md#download) · [Run from source](../README.md#build)

## 1. Edit a poster offline

**No account, key, speech pack or desktop permissions needed.** v0.4.0 opens on the practice canvas. On `main`, choose **Open practice canvas**. The [standalone HTML](open-skydive.html?raw=true) supports in-page exercises only.

Open **♫ Moon Beat → Poster**, paste this command and press Enter.

```text
Make the poster butter yellow, move the date to August 24, and put the sticker on the record
```

Check the yellow background, **08.24** and the sticker. **Export** saves an editable `.excalidraw` file. Click **×** to return. This exercise uses local rules. [Watch the recording](moon-beat/one-sentence.mp4?raw=true)

## 2. Find a departure time without an API key

1. Download the [sample field guide](field-guide.html?raw=true). Open it in a browser on your primary display.
2. In the desktop app, choose **Control desktop → Select area** and drag around the page. Choose **Local commands**, turn off **Guide only** and click **Enable desktop**.
3. Click the page to focus it. Enter `find then type "Sunset Ridge"` in the floating bar. Press Enter.
4. Check the target window. **Approve** the Find shortcut and text separately. Look for “Sunset Ridge” highlighted beside **17:40**.

**The selection limits screenshots and pointer targets. Keystrokes go to the focused window.** Choose **Cancel** for a wrong target. Move the mouse to pause, then click **Resume**. Press **Esc twice within one second** to exit. On `main`, one **Esc** stops the task and mutes the mic. Completed actions stay in effect.

## 3. Let a model see your screen

**v0.4.0** — From the canvas, choose **Connect model**, select a provider, enter your key and choose **Test connection → Use connection**. Try **Practice canvas → Allow canvas screenshots**, enter `Circle Favorite` and check the circle.

**[Current source build](../README.md#build)** — Click **Home** on the canvas. Choose **Single** for direct targeting. **Dual** checks clicks independently with a second request to the same model and key. Disagreement or timeout blocks the click. Expect extra latency and possible charges.

- **Selected area** — Start with **More settings → Model connection**. Choose a provider, enter your key and click **Test connection → Use connection**. Choose **Select area**, check the selection and click **Allow screenshots & control**.
- **Entire primary display** — Enter your **DeepSeek API key** on the launch screen. Verify the provider and click **Allow screenshots and desktop control**.

With the field guide visible, try `Circle the start time`. Review each proposed click before approving.

<img src="media/launch-en.png" width="560" alt="Current launch screen with Single, Dual, speech download and practice canvas">

**Privacy** — The connection test sends a fixed text. Vision tasks share screenshots, commands, partial transcripts and recent actions with your provider. Enabling early location sends DeepSeek a screenshot when the mic opens. API fees may apply. Keys last until you quit by default. Applying a new connection replaces any saved one.

## 4. Optional English and Mandarin speech

Choose **Set up speech → Download speech pack** on the canvas or **Download · 134 MB** on the new launch screen. Click the mic, allow access and speak. Click the waveform to stop. Audio stays local. On `main`, scrolling can start as you finish saying “Scroll down, then circle the start time.”

<a id="demos"></a>

## 5. Repeat the recordings

Start the [current source](../README.md#build) in Single mode and use a working copy. Wait for each step to finish. The recordings use synthetic speech and a script that checks the proposed menu items, keystrokes and formulas before approval. Review these yourself and cancel any misplaced or repeated action.

**[Analyze data in JupyterLab](media/jupyter-report.mp4?raw=true)**　Download [Study.ipynb](examples/Study.ipynb?raw=true) to an empty directory. Open it in JupyterLab with pandas and Matplotlib installed. The recording used the `Stocks.csv` sample bundled with Matplotlib 3.10.1. The download includes the plotting helpers in the first code cell. Expand and review the cell before running it. Only run code you trust.

1. Focus the notebook and say `Click on the Run menu, then click on Run All Cells.` The existing code reads the CSV, plots the series and exports a report.
2. With the tables visible, ask `How many rows are missing for each company?` Each column has 133 missing values. Then ask `Which year had the highest growth rate for Apple in this table?` Look for 2019 in the five years shown.
3. Say `Press the Page Down key once and finish the task.` With the charts in view, ask `Which company grew faster in 2021?` and then `What is the name of the saved file and how many years are in the report?` Compare the result with the [22-year report from the recording](examples/Report.html?raw=true).

**[Calculate averages in LibreOffice Calc](media/calc-averages.mp4?raw=true)**　Open the [workbook](examples/browser-timings.xlsx?raw=true) and select **B12**. The recording uses three Mandarin requests. In English, try `Calculate the average time for Single in the selected cell`, `Press Right once and finish the task`, then `Calculate the average time for Dual in the selected cell`. Check that **C12** is selected before the last request. Look for `=AVERAGE(B6:B11)` and `=AVERAGE(C6:C11)`. For [these 12 trials](benchmarks/native-browser.json), the averages are **5665.33** and **5650.67** ms.

## Troubleshooting

- **Window won't respond.** macOS requires Accessibility and Screen Recording under Privacy & Security. Use a non-elevated window on Windows. Linux needs X11, libX11 and libXtst. Use the canvas on Wayland.
- **Connection fails.** Check network access, key, quota and model permissions. A successful test only verifies a text response.
- **Wrong target.** Narrow the selection while keeping nearby labels visible.
- **Speech download fails.** Check GitHub access or [install offline](packaging.md#optional-speech-pack).
