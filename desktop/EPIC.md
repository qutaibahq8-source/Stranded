# Putting Stranded on the Epic Games Store

A step-by-step guide, in plain language. The Epic Games Store sells Windows and macOS games. It has no Linux client, so Linux stays Steam-only.

## Read this first: achievements

Epic requires a game that has achievements on another PC store to have them on Epic too. This applies to games added after 9 March 2023. Source: [Epic Games Store distribution](https://store.epicgames.com/en-US/distribution).

Stranded's eleven achievements work on Epic as well as Steam. You only have to set them up on Epic's side. Section 5 below shows how.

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

## 5. Set up Epic achievements

### How it works

- Epic has no web API for achievements. Source: [Epic knowledge base](https://dev.epicgames.com/community/learning/knowledge-base/7xloa/epic-online-services-is-there-an-achievements-web-api). So the game uses Epic's own SDK library, Epic Online Services (EOS). `epic.js` loads that library at run time.
- The Epic Games Launcher starts the game with a one-time login code (`-AUTH_PASSWORD=… -AUTH_TYPE=exchangecode`) and the sandbox ID (`-epicsandboxid=…`). You don't set these; the launcher does. Source: the open-source launcher [Legendary](https://github.com/legendary-gl/legendary/blob/master/legendary/core.py), which passes the same arguments.
- The game signs the player in with that code. It then gets their EOS player ID and unlocks the achievement. Sources: [exchange codes](https://dev.epicgames.com/docs/web-api-ref/authentication), [Connect](https://dev.epicgames.com/docs/web-api-ref/connect-web-api), [unlock achievements guide](https://dev.epicgames.com/docs/epic-online-services/player-and-game-data/achievements-interface/achievements-guide/unlock-achievements), [EOS_Achievements_UnlockAchievements](https://dev.epicgames.com/docs/api-ref/functions/eos-achievements-unlock-achievements).
- If the player is offline, the unlock is saved in `epic-pending.json` next to the saves. It is sent at the next sign-in.
- Without the launcher, `epic.json` or the SDK library, Epic support stays off. The game runs normally, and Steam is not affected.

### Steps in the Epic Developer Portal

1. **Achievements.** Open your product, then **Game Services → Achievements**. Create eleven achievements with exactly these IDs:
   `ACH_FIRST_PART`, `ACH_ALL_PARTS`, `ACH_CAMPFIRE`, `ACH_BOSS`, `ACH_ESCAPE`, `ACH_ESCAPE_HARDCORE`, `ACH_PACIFIST`, `ACH_EXPLORER`, `ACH_FIRST_FISH`, `ACH_ALL_FISH`, `ACH_BIG_FISH`.
   - Use the same names, descriptions and icons as on Steam.
   - Don't link them to stats. The game unlocks them directly.
   - The portal asks for an XP value for each one. Follow the limits it shows.
   - Do this for every deployment you use (Dev, Stage and Live).
   - Guide: [Achievements interface](https://dev.epicgames.com/docs/en-US/game-services/achievements).
2. **Client policy.** Open **Product Settings → Clients**. Make a client for the game itself, with a policy that:
   - has **User required** ticked, and
   - allows **Achievements → `unlockAchievementForLocalUser`** (and `findAchievementsForLocalUser` if you want).
   - The predefined **GameClient** policy is a good start. Never use the BuildPatchTool client here.
   - Source: [Client policy reference](https://dev.epicgames.com/docs/epic-online-services/eos-fundamentals/client-and-client-policy/client-policy-reference).
3. **Epic Account Services.** Open **Epic Account Services** and create an application.
   - Under **Permissions**, keep only **Basic Profile**.
   - Under **Linked Clients**, add the game client from step 2.
   - Fill in **Brand Settings** and ask for the brand review. Until it passes, only accounts in your organization can sign in.
4. **Write down** the Product ID, the Client ID and secret from step 2, and the Sandbox ID and Deployment ID of each deployment. They are under **Product Settings → SDK Download & Credentials**.

### Steps on your computer

1. **Get the SDK library.** Download the **EOS C SDK** from the Developer Portal (**SDK Download & Credentials**). From its `SDK/Bin` folder, copy one file into `desktop/eos/`:

   | Build | File |
   |---|---|
   | Windows | `EOSSDK-Win64-Shipping.dll` |
   | macOS | `libEOSSDK-Mac-Shipping.dylib` |

2. **Fill in `epic.json`.** Copy `desktop/epic.example.json` to `desktop/epic.json` and replace each `YOUR_…` value.
   - `deployments` maps each Sandbox ID to its Deployment ID, so one build works on Dev, Stage and Live. The launcher tells the game which sandbox it is in.
   - `achievements` maps the game's names to Epic's IDs. Leave it as is if you used the same IDs.
3. **Build.** The build copies `epic.json` and `eos/` into the game.
   - Both files are kept out of Git by `.gitignore`, so the GitHub workflow doesn't have them.
   - Build the Epic versions on your own computers: Windows with `npm run dist:win`, and the Mac with `npm run dist:mac`.

The client secret ends up inside the game. That's normal for EOS game clients, and it's why that client may only unlock achievements for the signed-in player.

### Test it

1. Upload a build (section 3) and label it for your Dev or Stage sandbox.
2. Start it from the Epic Games Launcher with an account in your organization.
3. Light a campfire. **Campfire** should show as unlocked in the launcher.

Good to know:
- The Epic overlay is off, like Steam's. To turn it on, set `"overlay": true` in `epic.json`.
- Changing **VSync** restarts the game. The one-time login code can't be used twice. The SDK tries its saved sign-in instead. If that fails, unlocks wait until the next start from the launcher.

## Saves on Epic

Epic's cloud saves are configured on Epic's side, like Steam Cloud. The game keeps its saves here:

| OS | Folder |
|---|---|
| Windows | `%APPDATA%\Stranded\saves\` |
| macOS | `~/Library/Application Support/Stranded/saves/` |

The files are `stranded.save.v1.json` and `stranded.settings.v1.json`.
