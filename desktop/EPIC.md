# Putting Stranded on the Epic Games Store

A step-by-step guide, in plain language. The Epic Games Store sells Windows and macOS games. It has no Linux client, so Linux stays Steam-only.

## Read this first: achievements

Epic requires a game that has achievements on another PC store to have them on Epic too. This applies to games added after 9 March 2023.

Stranded has seven Steam achievements. Before Epic will accept it, you need one of these:

- **Add Epic achievements (recommended).** This means connecting the game to Epic Online Services (EOS), Epic's SDK. The game already announces every unlock in `web/js/desktop.js`, so the work is limited to the desktop shell: sign in to EOS and send the same seven unlocks. **Not built yet.**
- **Remove achievements everywhere.** This is not recommended.

Source: [Epic Games Store distribution](https://store.epicgames.com/en-US/distribution).

## What it costs

- **$100 per game.** Epic pays it back once the game earns $1,000.
- Epic keeps **12%** of each sale; you keep **88%**.
- **Age rating:** free. You answer the IARC questionnaire in the developer portal.

Sources: [Epic self-publishing tools](https://store.epicgames.com/news/epic-games-store-launches-self-publishing-tools-for-game-developers-and-publishers), [distribution](https://store.epicgames.com/en-US/distribution).

## 1. Make the account and product

1. Sign up at the [Epic Developer Portal](https://dev.epicgames.com/portal) and create an **organization**.
2. Create a **product** called Stranded and pay the submission fee.
3. Fill in the payout and tax details.
4. Open **Epic Games Store → Artifacts and Binaries**. Create one **artifact** for Windows and one for macOS.
5. Write down four things:
   - the Organization ID
   - the Product ID
   - both Artifact IDs
   - the **BuildPatchTool credentials** (Client ID and Client Secret), created on the same page

## 2. Get the builds

Run the **Desktop builds** workflow on GitHub (see [README.md](README.md)) and download:

- **stranded-Windows**: upload the `win-unpacked/` folder.
- **stranded-macOS**: unzip `Stranded-1.0.0-universal-mac.zip` **on a Mac** and upload `Stranded.app`.

**macOS signing:** Epic installs Mac games through its launcher, and macOS Gatekeeper still checks them. Plan on signing and notarizing the Mac build with an Apple Developer account ($99/year). See **Signing** in [README.md](README.md).

## 3. Upload with BuildPatchTool

Download **BuildPatchTool** from **Artifacts and Binaries** and unzip it.

Put the Client Secret in an environment variable instead of on the command line.

Windows (PowerShell):

```powershell
$env:BPT_SECRET = "paste-the-client-secret-here"
```

```powershell
.\Engine\Binaries\Win64\BuildPatchTool.exe -OrganizationId="YOUR_ORG_ID" -ProductId="YOUR_PRODUCT_ID" -ArtifactId="YOUR_WINDOWS_ARTIFACT_ID" -ClientId="YOUR_CLIENT_ID" -ClientSecretEnvVar="BPT_SECRET" -mode=UploadBinary -BuildRoot="C:\Stranded\win-unpacked" -CloudDir="C:\Stranded\bpt-cache" -BuildVersion="1.0.0-win" -AppLaunch="Stranded.exe" -AppArgs=""
```

macOS, the same command with these values:

| Setting | Value |
|---|---|
| `-ArtifactId` | your macOS artifact ID |
| `-BuildRoot` | the folder that contains `Stranded.app` |
| `-AppLaunch` | `Stranded.app/Contents/MacOS/Stranded` |
| `-BuildVersion` | `1.0.0-mac` |

Rules:
- `-BuildVersion` must be new for every upload. It can be 1 to 100 characters, with no spaces.
- `-CloudDir` is a cache folder. It must not be the same folder as `-BuildRoot`.

Source: [BuildPatch Tool instructions](https://dev.epicgames.com/docs/epic-games-store/publishing-tools/uploading-binaries/bpt-instructions-180).

## 4. Label, test, release

1. Back in **Artifacts and Binaries**, label the new binary for testing.
2. Install it through the Epic Games Launcher with a test account and check:
   - The game starts and **Quit to desktop** works.
   - Saves survive a restart.
3. Fill in the store page:
   - description and screenshots
   - age rating (IARC questionnaire)
   - price and release date
4. Submit for review. Epic reviews the store page and the build.
5. When both pass, label the binary **Live** and release.

## Saves on Epic

Epic's cloud saves are configured on Epic's side, like Steam Cloud. The game keeps its saves here:

| OS | Folder |
|---|---|
| Windows | `%APPDATA%\Stranded\saves\` |
| macOS | `~/Library/Application Support/Stranded/saves/` |

The files are `stranded.save.v1.json` and `stranded.settings.v1.json`.
