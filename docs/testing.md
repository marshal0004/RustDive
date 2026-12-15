# Checking a build

Use Node 24 and run `npm ci` followed by `npx install-electron`. The desktop tests use a temporary application profile. The browser build is a single HTML document with no remote dependencies.

| Command | Coverage |
| --- | --- |
| `npm test` | Validation, cancellation, replay protection, provider isolation, OCR and Realtime events |
| `npm run build:demo` | Rebuilds the standalone HTML under out/ |
| `npx playwright-core install chromium` and `npm run test:ui` | English and Chinese, desktop and narrow screens, guide mode and takeover |
| `npm run test:desktop` | Electron practice canvas and annotation layer |
| `SKYDIVE_TEST_WAV=/path/to/command.wav npm run test:desktop` | Add a simulated microphone after installing the voice pack. Use a mono WAV saying “Change the color to sunset” followed by at least two seconds of silence. |
| `SKYDIVE_TEST_MODEL=1 npm run test:desktop` | Add a billable model decision and verification using the canvas. |
| `SKYDIVE_TEST_MODEL=1 node tools/benchmark.mjs 5` | Run the two-provider [latency test](benchmark.md). |

For the native test, install Xvfb, xauth, xdotool, libXtst and a compositor. Use a dedicated empty display. Never run this against a person's desktop. It moves the actual pointer, writes into a test window and exercises the clipboard.

```sh
xvfb-run -a -s "-screen 0 1440x900x24" sh -c 'xcompmgr -n & SKYDIVE_PRIVATE_XVFB=$DISPLAY npm run test:x11'
```

Enabling `SKYDIVE_TEST_MODEL=1` for that test additionally sends the **entire virtual screen** or OCR labels from it to your configured provider. Use a private display containing only the test. It asks the model to mark Save note and verifies the annotation against the actual button. For optional screenshot output set `SKYDIVE_SCREENSHOTS` to an existing local directory outside the repository.
