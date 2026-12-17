# Wideframe

Personal ultrawide video controls for Chrome and Edge: remove baked-in black
bars, fill the screen, stretch edges elastically, adjust picture, add an
ambient glow, and optionally smooth motion. Everything runs in the tab. There is
no account, analytics or remote code.

## Install

1. Download `Wideframe-<version>.zip` from the
   [Releases](../../releases) page and extract it somewhere you will keep it.
2. Open `chrome://extensions` (Edge: `edge://extensions`) and turn on
   **Developer mode**.
3. Click **Load unpacked** and choose the extracted `Wideframe` folder (the one
   containing `manifest.json`).
4. Refresh any open video page, start a video, then open Wideframe from the
   Extensions (puzzle-piece) menu.

Full usage notes are in [`Wideframe/START-HERE.txt`](Wideframe/START-HERE.txt).

## Repository layout

| Path | What it is |
| --- | --- |
| `Wideframe/` | The extension source. This folder is what gets packaged. |
| `tests/` | Playwright playback test and video fixtures. |
| `.github/workflows/` | CI: runs the tests, and publishes a release when a version tag is pushed. |

## Running the tests

```
python -m pip install playwright==1.56.0 Pillow==11.3.0
python -m playwright install --with-deps chromium
python tests/playback.py
```

## Making a release

1. Bump `version` in `Wideframe/manifest.json` (and the version line in
   `Wideframe/START-HERE.txt`).
2. Commit and push to `main`.
3. Tag and push the tag, for example:

   ```
   git tag v1.6.3
   git push origin v1.6.3
   ```

The workflow runs the tests, checks the tag matches the manifest version, and
publishes a GitHub Release with `Wideframe-<version>.zip` attached.
