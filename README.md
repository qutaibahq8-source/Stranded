# STRANDED

A storm tears your floatplane apart over the South Pacific and you go down in the lagoon of Ashfall Island, a remote volcano. Armed smugglers from the Red Tide crew have already stripped the wreck. Survive, take back the seven missing parts, refuel, repair the plane and fly out past the reef.

The game runs in any desktop browser with WebGL 2, and as a desktop app for Windows, macOS and Linux (see [Desktop, Steam and Epic](#desktop-steam-and-epic)). It's built with Three.js. The models were made or prepared in Blender, and they include photo-scanned rocks, props and weapons from Poly Haven. The original models are also exported as FBX for Unreal Engine 5.

## Play

The game streams about 55 MB of models and textures from `dist/assets/`, so it needs a local web server. With [Node.js](https://nodejs.org) installed:

```bash
npm run serve
```

Then open http://localhost:8080 in Chrome, Edge or Firefox. Play with a mouse and keyboard or a controller (Xbox, PlayStation or any standard gamepad), and turn the sound on.

**Resolution and frame rate:** the 3D scene is drawn at the **Render scale** (Settings → Graphics, 50% to 200% of your screen) and the interface always stays at your screen's resolution.
- Below 100%, the scene is upscaled with a bicubic filter and AMD FidelityFX contrast-adaptive sharpening (RCAS), for higher frame rates.
- Above 100%, it's supersampled: drawn larger and averaged down. 200% on a 4K screen draws a full 8K frame (7680 × 4320, the maximum). The **Cinematic** preset is Ultra at 150%.
- **Dynamic resolution** lowers the scale during heavy moments to hold your frame-rate limit, using the GPU's own timer where the browser provides one (it always does in the desktop app), and raises it again when there's headroom.
- Settings → Display has a frame-rate limit (30 to 240 FPS in a browser, up to 360 or unlimited in the desktop app with VSync off). The FPS counter shows frame time, CPU and GPU milliseconds and the resolution being drawn. A browser never draws faster than the display.

If the frame rate drops, lower Render scale first: it's the biggest single saving.

| Action | Keys |
| --- | --- |
| Move / sprint / crouch / jump | W A S D · Shift · C or Ctrl · Space |
| Look | Mouse (click the game to capture it) |
| Interact, search, pick up, install | E |
| Attack / aim | Left mouse / right mouse |
| Reload / quick use | R / F |
| Hotbar | 1–6 or mouse wheel · Q holsters |
| Inventory and crafting / map | Tab or I / M |
| Pause, save, settings | Esc |

With a controller: left stick moves (click it to sprint), right stick looks, **A** jumps, **B** crouches, **X** interacts or reloads, **Y** opens the inventory, **RT / LT** attack and aim, **LB / RB** change item, the D-pad uses items and opens the map, and **Menu** pauses. Menus and settings work with the D-pad or left stick, **A** and **B**. Settings → Controls has stick look speed and vibration. Button prompts switch to the controller as soon as you use it.

**Flying out:** board the plane once all seven parts are installed and it holds three cans of fuel. Then:
- Hold **W** for full throttle.
- Past about 50 kt, raise the nose with **↓** or by moving the mouse up.
- Bank with **A / D** and use the rudder with **Q / E**.
- Climb above about 400 ft and leave the island behind.
- With a controller: **RT / LT** throttle, left stick pitch and bank, **LB / RB** rudder.

## Where the parts are

| Part | Location |
| --- | --- |
| Engine cowling | Crash lagoon |
| Rudder | Broken Canopy |
| Battery | Silver Falls camp |
| Fuel pump | Bunker 7 |
| Magneto | The caldera camp |
| Left aileron | Lighthouse Point |
| Propeller | Smugglers' Cove, guarded by Silas Rook |

Fuel cans are at the fuel depot, and you need the toolbox from the wreck to install anything.

## What's in it

- **Look:**
  - Physically based sky and atmosphere, with aerial perspective and eye adaptation.
  - Ray-marched volumetric clouds that move with the weather.
  - Refractive water that absorbs light by depth, with real shorelines, surf and a waterfall.
  - Ambient occlusion, AgX tone mapping and colour grading.
  - Photoreal palms, jungle trees and ground cover with distance impostors, plus photo-scanned rocks and cliffs.
  - Animated smugglers, and first-person arms holding scanned weapons.
- **Story:** title screen, difficulty choice, an opening cutscene (storm, lightning strike, Mayday, crash) and an ending flight.
- **Island:** a 2.2 km map with beaches, jungle, a waterfall gorge, cliffs, a lighthouse, a bunker, a fuel depot, the smugglers' cove and an active caldera, plus three peninsulas to explore:
  - **Old Copra Estate** (south-east): an abandoned coconut plantation with rows of palms, the manager's bungalow, copra drying sheds, a water tower and an old truck. A Red Tide patrol shelters there.
  - **Radio Ridge** (north-east): a basalt mesa above sea cliffs with the gang's radio station, a 44 m guyed mast with a blinking beacon, a dish, a generator and a sniper tower.
  - **The mangroves** (south-west): tidal mud, creeks and prop-rooted mangrove trees, the deserted **Stilt Village** on its boardwalks and the trawler **Kaimana Maru** stuck in the silt.
  - **Motu Iti**: a palm islet on the reef, reached by wading across a sandbar, with a castaways' camp and a 1943 Catalina flying boat sunk in the shallows.
  - Every new place has stores to search and a note that tells part of its story.
- **Wildlife and the sea around you:**
  - Frigatebirds soar in thermals over the cliffs and the volcano. Brown boobies fish along the reef and plunge-dive with a splash. White terns and brown noddies flutter over the lagoon and the motu.
  - Plovers and tattlers feed on the beaches and reef herons stalk the mud. They take off when you come close, run or fire a shot, and settle again further along the shore.
  - Fruit bats come out at dusk. At night, fireflies flash in step in the mangrove trees.
  - Fish jump and skip in the shallows.
  - The Red Tide patrol boat circles outside the reef with its wake, its running lights and the sound of its outboards. It idles at the reef pass now and then.
  - A container ship crosses the horizon and sounds its horn as it passes.
- **Systems:**
  - Day/night cycle and changing weather.
  - Survival stats: health, hunger, thirst and stamina.
  - Crafting, campfires and respawn points.
  - Melee, bow and firearms.
  - Smuggler AI with stealth, patrols, a sniper and a boss.
  - Boars and crabs.
- **Interface:** map and journal notes, settings (graphics, audio, controls, accessibility) and save/continue.
- **Audio:** fully procedural, with no audio files. This includes bird calls, wingbeats, bats, splashes, the outboard engines, the ship's horn and a mangrove soundscape (snapping shrimp, lapping water, kingfishers by day, crickets at night).

## Build from source

```bash
npm install
```

```bash
npm run build
```

`npm run build` bundles the game into `dist/index.html` and copies every model and texture under `web/assets/` to `dist/assets/`, with a manifest the loader reads. `dist/stranded.html` is the same game as page content for hosting. It also writes `dist-desktop/`, the files the desktop app packages.

To regenerate the models, install Blender's Python module (Python 3.13, `pip install bpy==5.3.0`) and run `npm run assets`. It writes the GLBs to `web/assets/` and the FBX files to `unreal_export/`. Preview renders are in `blender/renders/`.

`node tools/flightsim.mjs` runs a headless check of the flight model.

## Desktop, Steam and Epic

`desktop/` wraps the game in Electron for Windows, macOS and Linux. The desktop app:
- runs offline and saves to files (Steam Cloud can sync them)
- has Fullscreen and VSync options, and an uncapped frame rate with VSync off
- adds Quit to desktop
- unlocks eight achievements on Steam and on the Epic Games Store (through the Epic Online Services SDK, which you add yourself: see the Epic guide)

GitHub builds all three platforms: **Actions → Desktop builds → Run workflow**.

- [desktop/README.md](desktop/README.md): build, run and sign
- [desktop/STEAM.md](desktop/STEAM.md): Steam step by step (depots, launch options, achievements, Steam Cloud, upload)
- [desktop/EPIC.md](desktop/EPIC.md): Epic Games Store step by step

## Unreal Engine

All 28 models are in `unreal_export/` as FBX, with each object's pivot, scale and forward axis noted. They cover:
- The plane, whose detachable parts are separate nodes.
- The smuggler, boar, crab and speedboat.
- Vegetation, structures, props and weapons.

See `unreal_export/README_UNREAL.md` for import settings. The gameplay code is the browser game. Unreal is a starting point for a port, not a second build.

## Layout

See `ARCHITECTURE.md` for the module map and conventions.

## Credits

- **Poly Haven** (polyhaven.com, CC0): rocks, cliffs, props, palm and tree bark, rifle, pistol, hatchet and machete. Details are in `web/assets/cc0/CREDITS.md`, `web/assets/veg/CREDITS.md` and `web/assets/weapons/CREDITS.md`.
- **MakeHuman community** (CC0), assembled with VRM Avatar Maker (MIT): the smugglers' bodies, clothing and hair.
- **Quaternius**, Universal Animation Library (CC0): idle, aim, shoot, reload, hit and death animations.
- **three.js examples** (MIT): the walk and run cycles from `Soldier.glb`.

The per-character breakdown is in `web/assets/chars/CREDITS.md`.
