# Portable Linux desktop

The Linux x64 archive includes Electron and the native libraries used for desktop control and speech recognition. Start with the practice canvas. It works offline without a key, Node.js, npm or a model download.

## Run the archive

Use a glibc-based Linux x64 desktop with Electron's system libraries and working Chromium sandbox support. Download both the archive and its matching checksum from the same release. In a fresh directory, as your regular desktop user, run

```sh
sha256sum -c open-skydive-linux-x64.tar.gz.sha256
tar -xzf open-skydive-linux-x64.tar.gz
cd open-skydive-linux-x64
./open-skydive
```

Keep the extracted files together. The checksum detects a damaged or mismatched download. The archive is unsigned. If your distribution blocks sandbox creation, check its user namespace and sandbox policy before launching.

- **Desktop control** needs an X11 session, libX11 and libXtst. On Wayland, use the practice canvas.
- **Reading labels** needs Tesseract in your PATH and the appropriate language data. For English and Simplified Chinese, install both packs and set `SKYDIVE_OCR_LANG=eng+chi_sim`.
- **Offline speech** is optional. Run `./install-voice` once, then restart. It uses curl, tar and bzip2 to fetch and verify the English/Chinese speech pack under `~/.cache/open-skydive`. To install a previously downloaded archive, pass its path as the first argument. Set `SKYDIVE_ASR_DIR` to use an existing extracted model.
- **Remote models** are optional. Use the variables in [the configuration example](../.env.example) in the launch environment. A local `resources/app/.env` is also recognized. Environment variables take precedence. Keep credentials outside any folder you redistribute.

## Rebuild

Use a clean Linux x64 checkout, Node.js 22.12 or newer, npm, GNU tar, gzip and the standard Debian or Ubuntu Apache license text at `/usr/share/common-licenses/Apache-2.0`. Keep npm's optional platform packages enabled. Use a temporary filesystem that permits execution.

```sh
npm ci
npx install-electron
npm test
node tools/package-desktop.mjs
(cd out && sha256sum -c open-skydive-linux-x64.tar.gz.sha256)
```

The packer checks the installed Electron version against the manifest and lockfile, stages the listed application files and Linux runtime dependencies, and loads Koffi, Sherpa ONNX and ws with the staged Electron binary. It normalizes archive ordering, timestamps and ownership. Build from trusted clean dependencies. The version checks alone cannot verify local modifications to installed binaries.

Only the tarball and its checksum under `out/` are distribution artifacts. The source allowlist excludes credentials, profiles, recordings, test fixtures and voice models. When adding application files, update the list in [the packer](../tools/package-desktop.mjs). Test the extracted binary away from the checkout before publishing. Use [the isolated display tests](testing.md) for real mouse and keyboard input.
