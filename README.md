# Global Speed for Safari

A Safari-native (WebKit / MV3) 1:1 re-implementation of **Global Speed**, packaged as an Apple Silicon native macOS Safari Web Extension app.

## Features
- **Global & Per-Tab Pinned Speed (`0.07x` – `16.0x`)**: 3×4 preset grid, wheel micro-adjustment, anti-reset speed lock (`ratechange` / `loadedmetadata` / `play` guards), live toolbar badge.
- **Safari / WebKit Native Engine**: Shadow DOM + iframe discovery (`all_frames: true`), `webkitPreservesPitch`, Safari native PiP (`webkitSetPresentationMode`), lazy WebAudio graph (avoids Safari CORS silence when volume ≤ 100% and EQ/mono are off).
- **Media & A-B Repeat**: Play/Pause, `±5s` seek, `±1 frame` step, Loop, PNG screenshot, A-B loop repeat.
- **Video FX & Audio Boost**: Brightness/contrast/saturation/grayscale/invert/scale/rotate/flip; 0%–400% gain boost, 3-band EQ, stereo pan, mono downmix.
- **Domain Rules & Classic Shortcuts**: Per-domain automatic speed rules + `A`/`S`/`D`/`Z`/`X`/`,`/`.`/`P` with Apple frosted HUD (auto-disabled inside text inputs).

## Enable in Safari (Locally Signed Build)
1. Launch `~/Applications/Global Speed for Safari.app` once so macOS registers the extension.
2. In **Safari → Settings → Advanced**, check **Show features for web developers**.
3. In Safari's menu bar: **Develop → Allow Unsigned Extensions** (needed once per Safari session when not signed with a paid Apple Developer ID; or open `xcode-proj/Global Speed for Safari/Global Speed for Safari.xcodeproj` in Xcode and select your personal Apple ID Team to sign permanently).
4. In **Safari → Settings → Extensions**, enable **Global Speed for Safari** and grant **Always Allow on Every Website**.

## Development & Tests
```bash
node --test tests/core.test.mjs
```
