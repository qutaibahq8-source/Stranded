# Stranded desktop build

The desktop build is the same game wrapped in [Electron](https://www.electronjs.org/), a Chromium-based app shell.
It runs offline and saves to files. It can also draw faster than your monitor's refresh rate.
Use it for Steam and the Epic Games Store.

- **Windows:** installer (`.exe`) and a plain folder (`win-unpacked/`)
- **macOS:** `.dmg` and `.zip` (one universal build for Intel and Apple Silicon)
- **Linux:** `.AppImage` and a plain folder (`linux-unpacked/`)

Store guides: [STEAM.md](STEAM.md) and [EPIC.md](EPIC.md).

## Get the builds without installing anything

GitHub can build all three platforms for you:

1. Open the repository on GitHub.
2. Go to **Actions**, then **Desktop builds**.
3. Click **Run workflow**.
4. When the run finishes (about 10–15 minutes), download **stranded-Windows**, **stranded-macOS** and **stranded-Linux** from the bottom of the run page.

Pushing a tag such as `v1.0.0` runs the workflow too.

## Build on your own computer

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
npm ci
```

```bash
npm run build
```

```bash
cd desktop
```

```bash
npm ci
```

Then play it straight away:

```bash
npm start
```

Or package it. Each command builds for the computer you run it on, so build the macOS version on a Mac:

```bash
npm run dist
```

The results land in `desktop/release/`.

## What the desktop build adds

| | Browser | Desktop |
|---|---|---|
| Frame rate | Never faster than the display | **Unlimited** with VSync off (Settings → Display) |
| Saves | Browser storage | Files, which Steam Cloud can sync |
| Fonts and assets | Fonts from Google Fonts | Everything local, no network at all |
| Menus | | **Quit to desktop**, **Fullscreen**, **VSync** |
| Achievements | | Steam achievements when launched from Steam. Epic achievements when launched from the Epic Games Launcher (needs setup, see [EPIC.md](EPIC.md)) |

- **F11** or **Alt+Enter** switches between fullscreen and a window.
- Changing **VSync** asks to restart. A game in progress is saved first.
- With VSync off, the **Frame rate limit** setting offers Unlimited, 30, 60, 120, 144, 240 or 360 FPS.

### Where saves live

| OS | Folder |
|---|---|
| Windows | `%APPDATA%\Stranded\saves\` |
| macOS | `~/Library/Application Support/Stranded/saves/` |
| Linux | `~/.config/Stranded/saves/` |

`stranded.save.v1.json` holds the game save and `stranded.settings.v1.json` holds the settings.
`desktop.json` sits one folder up and holds the window mode and VSync.

## How it is put together

| File | Job |
|---|---|
| `main.js` | Opens the window and serves the game from `resources/game` over a private `app://` address. Stores saves and handles quit, restart, Steam and Epic. |
| `epic.js` | Epic achievements through the EOS SDK library. Off unless the Epic launcher started the game and `epic.json` and `eos/` are set up. |
| `epic.example.json` | Template for `epic.json` (your Epic IDs). The real `epic.json` and `eos/` are not committed. |
| `preload.js` | The only bridge the page sees (`window.strandedDesktop`). Every call is checked in `main.js`. |
| `build/icon.png` | App icon, 1024×1024. electron-builder makes the `.ico` and `.icns` from it. |
| `../web/js/desktop.js` | The game side: file saves, achievements, Quit to desktop. Does nothing in a browser. |
| `../tools/build.mjs` | Writes `dist-desktop/`, the page and assets that get packaged. |

**Security:**
- The page has no Node.js access. It runs sandboxed with context isolation.
- It cannot navigate away or open new windows.
- It may only use pointer lock and fullscreen.
- A Content-Security-Policy blocks every network request.

**Frame rate:**
- Chromium is asked for the high-performance GPU.
- With VSync off, the shell adds `--disable-frame-rate-limit` and `--disable-gpu-vsync`. The game's own **Frame rate limit** then decides the pace.

## Signing (optional, recommended before release)

Unsigned builds work but warn users:
- **Windows** shows "Windows protected your PC" (SmartScreen).
- **macOS** blocks apps opened from a download. Steam's own downloads usually aren't affected.

To sign in the GitHub workflow, add these repository secrets (**Settings → Secrets and variables → Actions**):

| Secret | What it is |
|---|---|
| `CSC_LINK` | Your code-signing certificate (`.p12`/`.pfx`) as base64 |
| `CSC_KEY_PASSWORD` | The certificate's password |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | macOS notarization. Needs an Apple Developer account ($99/year). |

Without them:
- **Windows and Linux** are unsigned.
- **macOS** gets an ad-hoc signature, which is enough to run on Apple Silicon but not enough for Gatekeeper.

## Testing

`npm start` runs the game from `../dist-desktop`. **F12** opens the developer tools in that mode.

To try software rendering (no GPU), pass Chromium switches through an environment variable:

```bash
STRANDED_CHROMIUM_SWITCHES="--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader" npm start
```
