# STRANDED

A storm tears your floatplane apart over the South Pacific and you go down in the lagoon of Ashfall Island, a remote volcano. Armed smugglers from the Red Tide crew have already stripped the wreck, and they aren't the only danger: dinosaurs live here. Survive, tame them, build a base, take back the seven missing parts, refuel, repair the plane and fly out past the reef.

The game runs in any desktop browser with WebGL 2, and as a desktop app for Windows, macOS and Linux (see [Desktop, Steam and Epic](#desktop-steam-and-epic)). It's built with Three.js. The models were made or prepared in Blender, and they include photo-scanned rocks, props and weapons from Poly Haven. The original models are also exported as FBX for Unreal Engine 5.

## Play

The game streams about 75 MB of models, textures and voices from `dist/assets/`, so it needs a local web server. With [Node.js](https://nodejs.org) installed:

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
| Level, stats and blueprints | K |
| Tame animals: manage / follow me / stay here | G / J / U |
| Building: place / turn / pick up | Left mouse / R / G |
| Riding: steer / jump or climb / descend / attack / change view / get down | W A S D and mouse / Space / C / Left mouse / V / E |
| Pause, save, settings | Esc |

With a controller: left stick moves (click it to sprint), right stick looks, **A** jumps, **B** crouches, **X** interacts or reloads, **Y** opens the inventory, **RT / LT** attack and aim, **LB / RB** change item, the D-pad uses items and opens the map, and **Menu** pauses. Menus and settings work with the D-pad or left stick, **A** and **B**. Settings → Controls has stick look speed and vibration. Button prompts switch to the controller as soon as you use it.

The D-pad's right side manages a tame animal (again for follow and stay). While riding, **LB** changes the view and **X** gets down.

**Animals:** seven prehistoric species live on the island, about 100 animals at a time.

| Animal | Nature | Eats | Ride it |
| --- | --- | --- | --- |
| Dodo | Harmless | Berries, coconuts | No |
| Parasaurolophus | Runs away | Berries, coconuts | Fast, the first saddle you can make (level 6) |
| Utahraptor | Hunts in packs | Meat, fish | Faster, jumps high (level 9) |
| Triceratops | Leave it alone and it leaves you alone | Berries, coconuts | Gathers wood, fiber and berries (level 12) |
| Pteranodon | Runs away | Fish, meat | **Flies** (level 15) |
| Tyrannosaurus | Hunts everything | Meat | The strongest fighter (level 22) |
| Brontosaurus | Peaceful, 23 m long | Berries, coconuts | Clears whole thickets (level 26) |

- **Taming:** knock the animal out with a **Club** or **Sedative Arrows** (press R with the bow in hand to switch arrows). Each one has a favourite food: put it in the animal's pack with E and it eats by itself. Its torpor falls all the time, so keep giving it **Sedative** or it wakes up. The less you hurt it, the better it turns out.
- **Companions** follow you, guard a place, fight at your side or carry your things. Make a saddle, put it on and ride. They gain levels too.
- Hunters attack smugglers as readily as they attack you, and smugglers shoot back. Animals you kill can be carved for meat, hide, bone and feathers.

**Levels:** everything you do gives experience, up to level 60. Each level gives a point for your body (health, stamina, lungs, food, water, carrying, strength, speed) and points for **blueprints**, which unlock new things to craft. What you carry has weight: over the limit you walk slowly.

**Tools and iron:** a hatchet or axe brings more wood, a pickaxe more stone. Rust-red boulders hold iron ore. Build a **Forge** to smelt ore or scrap into ingots, then make iron tools, ammunition and the heavy saddles at a **Workbench**.

**Building a base:** lay a foundation, then walls, doorways, doors, windows, ceilings, stairs, railings and a thatched roof, in wood or stone. Pieces snap together and need support: knock out what holds them up and they fall. A **Storage Chest** keeps your things, a **Bed** lets you sleep through the night and is where you wake up if you die, and **Wooden Spikes** hurt whatever runs into them. Big animals can break wooden walls; stone holds.

**Flying out:** board the plane once all seven parts are installed and it holds three cans of fuel. Then:
- Hold **W** for full throttle.
- Past about 50 kt, raise the nose with **↓** or by moving the mouse up.
- Bank with **A / D** and use the rudder with **Q / E**.
- Climb above about 400 ft and leave the island behind.
- With a controller: **RT / LT** throttle, left stick pitch and bank, **LB / RB** rudder.

**Fishing:** craft a **Fishing Rod** (3 wood, 6 fiber, 1 scrap) and stand at the water's edge.
- Hold the left mouse button (RT) to wind up and let go to cast. The longer you hold, the farther the float goes.
- Wait for a bite. When something nibbles, the float twitches: don't strike yet. When it goes under, click (RT) to strike.
- With a fish on, hold to reel while it rests and let go while it runs. The bar under the crosshair is the line tension: reel against a run and the line snaps; leave the line slack too long and the fish throws the hook. Bring it to your feet or into the shallows to land it.
- Hold the button to wind the float in, or press R (X) to reel it straight back.
- **Cut Bait** (from 1 raw fish or 1 raw meat) goes on the hook when you cast. Bites come about twice as fast and bigger fish take it. Fish also bite best at dawn and dusk.
- The **spear** takes fish in the shallows or under water, and an **arrow** through a fish brings it in with the arrow. Move slowly: running, splashing or a gunshot sends fish flying.
- A **Fish Trap** (6 wood, 10 fiber) set in knee-deep water catches small fish on its own while you do other things. Come back and press E to empty it, or E on an empty trap to pick it up.
- Each fish gives one or more **Raw Fish**. Cook it at a campfire.
- Ten species live in different water: mullet and bonefish on the sand flats, goatfish on the lagoon floor, parrotfish, surgeonfish and peacock groupers on the reef, trevally along the reef edge and the drop-off, mangrove jacks in the creeks, jungle perch in the pool under the falls, and giant trevally (up to 40 kg) in the reef pass. The pause menu keeps a catch log of every species, how many you've caught and the biggest.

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
  - Dinosaurs sculpted for this game: every scale is part of the skin's relief, with wrinkles, scars, mud on the feet and finer detail as you come close. Their steps are planted on the ground they walk on.
  - Physically based sky and atmosphere, with aerial perspective and eye adaptation.
  - Ray-marched volumetric clouds that move with the weather.
  - Refractive water that absorbs light by depth, with real shorelines, surf and a waterfall.
  - Ambient occlusion, AgX tone mapping and colour grading.
  - Photoreal palms, jungle trees and ground cover with distance impostors, plus photo-scanned rocks and cliffs.
  - Animated smugglers, and first-person arms holding scanned weapons.
  - Small things underfoot: shells, coral, pebbles and seaweed along the tide line, beach vines, fallen leaves, twigs, palm fronds and wildflowers. Sand has wind ripples, and you and the smugglers leave footprints that the waves wash away.
  - Storms with branching lightning that lights the clouds and the island from where it strikes.
- **Story:** title screen, difficulty choice, a two-minute opening cutscene (the flight, the storm, the lightning strike, the Mayday, the crash, the raid on the wreck) and an ending flight home.
- **Voices:** your character talks as you play: finding parts, reaching new places, getting hurt, hungry or lost in thought. The radio, Silas Rook, the smugglers and every note are voiced too (106 lines). Everything has subtitles. Settings → Audio has a **Voices** volume and **Narration**: Full, Story only or Off.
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
  - Schools of ten kinds of fish swim the flats, the lagoon, the reef, the mangrove creeks and the waterfall pool, each in the water and the depth it would live in. They scatter when you come close.
  - The Red Tide patrol boat circles outside the reef with its wake, its running lights and the sound of its outboards. It idles at the reef pass now and then.
  - A container ship crosses the horizon and sounds its horn as it passes.
- **Systems:**
  - Day/night cycle and changing weather.
  - Survival stats: health, hunger, thirst and stamina.
  - Crafting, campfires and respawn points.
  - Melee, bow and firearms.
  - Fishing with a rod, spear, bow or traps, with a catch log.
  - Smuggler AI with stealth, patrols, a sniper and a boss.
  - Boars and crabs.
  - Seven prehistoric species with their own behaviour, taming, riding and flying, companions with orders.
  - Levels, stat points, blueprints and carry weight.
  - Base building with snapping, support and damage, storage, beds and traps.
  - Mining, smelting and iron tools.
- **Interface:** map and journal notes, settings (graphics, audio, controls, accessibility) and save/continue.
- **Audio:** apart from the voices, every sound and all the music are made by code as you play. This includes bird calls, wingbeats, bats, splashes, the outboard engines, the ship's horn and a mangrove soundscape (snapping shrimp, lapping water, kingfishers by day, crickets at night), and the fishing sounds (cast, float, bite, the reel's ratchet and drag, the line snapping).

## Build from source

```bash
npm install
```

```bash
npm run build
```

`npm run build` bundles the game into `dist/index.html` and copies every model and texture under `web/assets/` to `dist/assets/`, with a manifest the loader reads. `dist/stranded.html` is the same game as page content for hosting. It also writes `dist-desktop/`, the files the desktop app packages.

To regenerate the models, install Blender's Python module (Python 3.13, `pip install bpy==5.3.0`) and run `npm run assets`. It writes the GLBs to `web/assets/` and the FBX files to `unreal_export/`. Preview renders are in `blender/renders/`.

To change what is said, edit `web/js/voice/script.json` and run `tools/voice/make_voice.py`. You can also replace any line with your own recording, from an actor or a service such as ElevenLabs: see [tools/voice/takes/README.md](tools/voice/takes/README.md). Finished sets are kept in `tools/voice/packs/`; `node tools/voice/use.mjs <set>` followed by `npm run build` switches between them.

`node tools/flightsim.mjs` runs a headless check of the flight model.

## Desktop, Steam and Epic

`desktop/` wraps the game in Electron for Windows, macOS and Linux. The desktop app:
- runs offline and saves to files (Steam Cloud can sync them)
- has Fullscreen and VSync options, and an uncapped frame rate with VSync off
- adds Quit to desktop
- unlocks eleven achievements on Steam and on the Epic Games Store (through the Epic Online Services SDK, which you add yourself: see the Epic guide)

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

- **Poly Haven** (polyhaven.com, CC0): rocks, cliffs, props, palm and tree bark, rifle, pistol, hatchet and machete. Also the planks, tin, rust, concrete and canvas surfaces. Details are in `web/assets/cc0/CREDITS.md`, `web/assets/veg/CREDITS.md`, `web/assets/weapons/CREDITS.md` and `web/assets/surf/CREDITS.md`.
- **MakeHuman community** (CC0), assembled with VRM Avatar Maker (MIT): the smugglers' bodies, clothing and hair.
- **Quaternius**, Universal Animation Library (CC0): idle, aim, shoot, reload, hit and death animations.
- **Kokoro-82M** (hexgrad, Apache-2.0): the synthetic voices, run locally. Details are in `web/assets/voice/CREDITS.md`.
- **three.js examples** (MIT): the walk and run cycles from `Soldier.glb`.

The per-character breakdown is in `web/assets/chars/CREDITS.md`.
