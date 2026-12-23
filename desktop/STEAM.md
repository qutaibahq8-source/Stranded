# Putting Stranded on Steam

A step-by-step guide, in plain language. You do the account steps on Valve's website. Everything game-side is already built:
- the desktop app
- eleven Steam achievements
- save files that Steam Cloud can sync

## What it costs and how long it takes

- **$100 per game** (the Steam Direct fee). Valve pays it back once the game has earned $1,000 in adjusted gross revenue.
- **30 days** must pass between paying the fee and releasing.
- Your store page must show as **Coming Soon** for at least **two weeks** before release.
- Valve reviews the store page and the build before launch. Allow about a week for each.

Sources: [Steam Direct fee](https://partner.steamgames.com/doc/gettingstarted/appfee), [Steam Direct](https://partner.steamgames.com/steamdirect).

## 1. Make the Steamworks account

1. Sign up at [partner.steamgames.com](https://partner.steamgames.com/).
2. Fill in the company or personal details, bank details and tax form, and complete the identity check.
3. Pay the $100 fee. You get an **App ID**, a number such as `2345670`.

## 2. Create the depots

A depot is one set of files. Make one per operating system.

1. In Steamworks, open your app and go to **SteamPipe → Depots**.
2. Add three depots and set each one's operating system:

   | Depot | Operating system | Holds |
   |---|---|---|
   | App ID + 1 | Windows | `win-unpacked/` |
   | App ID + 2 | macOS | `Stranded.app` |
   | App ID + 3 | Linux + SteamOS | `linux-unpacked/` |

3. Click **Save**. Then publish (see step 8).

## 3. Set the launch options

Go to **Installation → General Installation → Launch Options** and add three entries:

| Operating system | Executable | Arguments |
|---|---|---|
| Windows | `Stranded.exe` | *(none)* |
| macOS | `Stranded.app` | *(none)* |
| Linux + SteamOS | `stranded` | `--no-sandbox` |

**Linux needs `--no-sandbox`.** Steam runs Linux games inside its own container. Chromium's sandbox can't start inside that container, so without the flag the game closes on launch.

The game only loads its own files, cannot navigate anywhere and makes no network requests, so turning the sandbox off here is low-risk.

## 4. Add the achievements

Go to **Stats & Achievements → Achievements** and add these. The **API name** must match exactly; the game uses it.

| API name | Name | Description | How it unlocks |
|---|---|---|---|
| `ACH_FIRST_PART` | First Fix | Install your first plane part. | First part installed |
| `ACH_ALL_PARTS` | Airworthy | Install all seven parts on the plane. | Seventh part installed |
| `ACH_CAMPFIRE` | Signal Fire | Build a campfire. | Campfire built |
| `ACH_BOSS` | Dethroned | Defeat Silas Rook, the smugglers' boss. | Boss killed |
| `ACH_ESCAPE` | Wheels Up | Fly off the island. | Ending reached |
| `ACH_ESCAPE_HARDCORE` | Against All Odds | Escape on Hardcore. | Ending reached on Hardcore |
| `ACH_PACIFIST` | No Blood on the Sand | Escape without killing a single smuggler. | Ending reached with 0 smugglers killed |
| `ACH_EXPLORER` | Cartographer | Discover every place on the island. | Last place on the map discovered |
| `ACH_FIRST_FISH` | Fish On | Catch your first fish. | First fish landed, speared, shot or trapped |
| `ACH_ALL_FISH` | Reef Naturalist | Catch all ten species of fish. | Tenth species added to the catch log |
| `ACH_BIG_FISH` | The One That Didn't Get Away | Land a fish of 15 kg or more. | A fish of 15 kg or more caught |

- Each achievement needs two square icons, **256×256** JPG: one in colour (unlocked) and one grey (locked).
- You can rename or reword any of them. Only the API names are fixed.
- Unlocking happens in `web/js/desktop.js`. The allowed list is in `desktop/main.js`.

## 5. Turn on Steam Cloud

Saves are plain files, so Steam's **Auto-Cloud** can sync them with no extra code.

1. Go to **Application → Steam Cloud**.
2. Set **Byte quota per user** to `10000000` (10 MB) and **Number of files allowed per user** to `20`.
3. Under **Auto-Cloud → Root Paths**, add one path:

   | Root | Subdirectory | Pattern | OS | Recursive |
   |---|---|---|---|---|
   | `WinAppDataRoaming` | `Stranded/saves` | `*.json` | All OSes | No |

4. Under **Root Overrides**, map that root for the other two systems:

   | Original root | OS | New root | Add/Replace path |
   |---|---|---|---|
   | `WinAppDataRoaming` | macOS | `MacAppSupport` | *(empty)* |
   | `WinAppDataRoaming` | Linux | `LinuxHome` | `.config` |

   These give the same folder the game uses on each system:
   - `%APPDATA%\Stranded\saves` on Windows
   - `~/Library/Application Support/Stranded/saves` on macOS
   - `~/.config/Stranded/saves` on Linux

5. Save and publish. Steam shows the resolved path for each OS; check that it matches the folders above.

Source: [Steam Cloud](https://partner.steamgames.com/doc/features/cloud). Valve recommends one root with overrides for cross-platform saves.

## 6. Get the builds

Run the **Desktop builds** workflow on GitHub (see [README.md](README.md)) and download the three results:

- **stranded-Windows** contains `win-unpacked/`.
- **stranded-macOS** contains `Stranded-1.0.0-universal-mac.zip`. Unzip it on a Mac to get `Stranded.app`. Unzipping on Windows can break the app.
- **stranded-Linux** contains `linux-unpacked/`.

Upload the plain folders, not the installers. Steam installs and updates the files itself.

## 7. Upload with SteamPipe

1. Download the **Steamworks SDK** from the Steamworks site (**Downloads**) and unzip it.
2. Open `sdk/tools/ContentBuilder/`. Create these folders and copy the builds in:

   ```
   ContentBuilder/
     content/
       windows/   ← everything inside win-unpacked/ (Stranded.exe at the top)
       macos/     ← Stranded.app
       linux/     ← everything inside linux-unpacked/ (stranded at the top)
     scripts/
       app_build_stranded.vdf   ← from desktop/steam/ in this repository
   ```

3. Open `app_build_stranded.vdf`. Replace `1234560` with your App ID and `1234561`–`1234563` with your depot IDs.
4. Upload, from `ContentBuilder/builder/` (Windows), `builder_osx/` (macOS) or `builder_linux/` (Linux):

   ```bash
   steamcmd +login YOUR_BUILD_ACCOUNT +run_app_build ../scripts/app_build_stranded.vdf +quit
   ```

   Use a separate Steam account for uploading. Give it only the "Edit App Metadata" and "Publish App Changes To Steam" permissions. The first login asks for a Steam Guard code.

5. In Steamworks, go to **SteamPipe → Builds**. Find the new build and set it live on the **default** branch. To test privately first, use a password-protected beta branch.

Source: [Uploading to Steam](https://partner.steamgames.com/doc/sdk/uploading).

## 8. Publish the settings

Changes in Steamworks only take effect after you publish them:
1. Go to **Publish**.
2. Click **Prepare for Publishing**.
3. Type the confirmation code.

Do this after every round of changes to depots, launch options, achievements or Steam Cloud.

## 9. Test it

1. In Steamworks, go to **Users & Permissions → Request Steam Product Keys**. Make a few keys and redeem one in your own Steam client.
2. Install from your Steam library on each system you can.
3. Check that:
   - The game starts fullscreen, and **Quit to desktop** works.
   - Building a campfire unlocks **Signal Fire** (a Steam pop-up appears in the corner).
   - Saving on one computer and continuing on another works (Steam Cloud).

To test outside Steam, put a file called `steam_appid.txt` with your App ID next to `Stranded.exe`, or inside `Stranded.app/Contents/Resources/`. Then start the game while Steam is running. Remove it before uploading; Steam supplies the ID itself.

## 10. Store page

Steam asks for these on the store page upload screens, which list the exact sizes:
- capsule images (header, small, main, vertical)
- library images (capsule, hero, logo)
- at least five 1920×1080 screenshots
- a trailer, recommended

The title screen and the cutscene make good source material. The 1024×1024 app icon is at `desktop/build/icon.png`.

When the store page and build reviews pass and the waiting periods are over, click **Release**.

## Known limits

- **Steam overlay:** Shift+Tab is off. The overlay is unreliable in Chromium-based games, so the shell doesn't start it. Achievements and cloud saves don't need it.
- **Steam Deck:** The game plays with keyboard and mouse. A controller layout has to be made in Steam Input, or the game needs gamepad support, before the Deck review can mark it Verified.
- **Windows:** The installer and `.exe` are unsigned unless you add a certificate (see [README.md](README.md)). Steam downloads don't trigger SmartScreen, so this matters mainly outside Steam.
