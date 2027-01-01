# STRANDED — Architecture & Contracts

Single source of truth for every module. If code and this file disagree, fix one of them.

## Layout

```
stranded/
  blender/build_assets.py   Blender (bpy 5.3, headless) script: models every asset, exports GLB + FBX
  web/assets/*.glb          Game-ready models (written by the Blender script)
  unreal_export/*.fbx       Same models as FBX for importing into Unreal Engine 5
  web/js/                   Game source (ES modules, bundled by esbuild)
    main.js                 Boot, renderer, state machine, main loop
    data.js                 Items, recipes, POIs, parts, settings defaults (shared)
    events.js               Event bus (shared)
    audio.js                Procedural Web Audio engine (the only recordings are the voices)
    voice.js                Spoken lines: what is said, when, and in what order (see Voices)
    voice/                  script.json (every line, its speaker and effect) and durations.json (generated)
    cutscene.js             The opening and the ending, shot by shot
    cockpit.js              Working dials fitted to the plane's panel for the cutscenes
    ui/ui.js                All DOM UI: menus, settings, HUD, inventory, map, subtitles
    ui/ui.css               UI styles (imported as text by esbuild)
    ui/icons.js             Inline SVG item & HUD icons
    desktop.js              Desktop-only hooks (file saves, achievements, quit); no-op in a browser
    input.js                Keyboard and mouse, plus the analog and virtual-key channels the gamepad feeds
    gamepad.js              Standard-mapping gamepads: play, flight and menu mappings, rumble, prompt switching
    survive.js              Ties together animals, levels, bases, ore and their panels (G.survival)
    progress.js             Experience, levels, stat points, blueprints, carry weight (G.progress)
    dinos/                  species.js (numbers), rig.js (procedural animation), dino.js (one animal), index.js (all of them: G.dinos), saddle.js
    building/               pieces.js (models, colliders, strength), index.js (placing, snapping, support, chests, doors: G.building)
    ui/survival.js          The animal, level and chest panels
    post.js                 Post chain; ends with the resample pass (supersample or upscale + RCAS sharpening)
    ...                     world/, player, ai, plane, cutscene, fx, etc.
  web/fonts/                UI fonts (OFL) for the offline desktop build
  blender/dino_core.py      Mesh, UV, skin-relief and glTF tools for the animals; dino_species.py sculpts and paints each one
  tools/dino/lod.mjs        Adds the distance meshes to web/assets/dino/*.glb (run after dino_species.py)
  tools/voice/              make_voice.py voices the script; takes/ holds recordings that replace a line
  tools/build.mjs           Bundles everything into dist/ (browser), dist-artifact/ and dist-desktop/
  desktop/                  Electron shell (main.js, preload.js), electron-builder config, Steam/Epic guides
  .github/workflows/        desktop.yml builds Windows, macOS and Linux packages
```

Run: `npm run assets` (Blender) then `npm run build`. Blender runs headless through the `bpy` module: use Python 3.13 with `pip install bpy==5.3.0`.

## World layout (`web/js/world/`)

- `heightfield.js`: the analytic island (no three.js; it also runs in Node). The coast is the original outline plus three peninsula lobes (`LOBES`: plantation SE, ridge NE, mangroves SW). `coastRadius`, `reefRadius` (follows the coast), `regionAt(x, z)` (0..1 weights per lobe), `LAND_EXTENT`, `MOTU` and `SANDBAR`. `GRID.half` is 1120 m.
- `regions.js`: planting plans shared by vegetation and buildings: `CLEARINGS` (no plants), `plantationPalms()` (estate rows) and `mangroveTrees()` (cached; the vegetation pass sets `planted` on the trees it drew, so their prop roots match).
- `materials.js`: procedural tileable surfaces (rust, painted steel, tin, weatherboard, timber, concrete, thatch, weave, navy paint) with albedo, normal and roughness maps. `surface(kind, opts)` returns a material; `boxMetres()` gives box UVs in metres.
- `outposts.js`: builds the new places from code (`Outposts`, created by `Structures.build()`): the estate, Radio Ridge, the Stilt Village, mangrove roots, the trawler, Motu Iti and the Catalina. Each building is merged per material (`bake`) and added to collision. `update()` blinks the mast beacon.
- `life.js`: ambient life (`AmbientLife`, built in `main.js` after `Structures`, updated every frame after it, hidden during the opening cutscene).
  - Birds: one `InstancedMesh` per species (frigate, booby, tern, plover, heron, bat; six draw calls). Geometry is built from code, with wings flapped in the vertex shader. The per-instance `aAnim` attribute holds flap phase, amplitude and fold; legs swing back in flight.
  - Behaviour is per bird on the CPU: soaring circles, booby plunge-dives, tern wandering, shorebird flocks and herons that flush and resettle. A `weapon:fired` event flushes birds within 90 m.
  - Fireflies are a `Points` cloud placed on the nearest mangrove trees. Jumping fish are a small instanced pool.
  - `PatrolBoat` (the `speedboat` GLB on a smoothed loop in water deeper than 12 m outside the reef) and `CargoShip` (built from boxes and an extruded hull) each have a `Wake` (foam ribbons that ride `water.waveHeight`) and navigation lights.
  - The sounds are in `audio.js`: `tern_call`, `booby_call`, `plover_call`, `heron_croak`, `bird_flush`, `bat_chitter`, `ship_horn`, the `outboard` loop and the `mangrove` ambience layer (`setAmbience({ mangrove })`).
- `fish.js`: fish you can catch (`FishSystem`, built in `main.js` after `AmbientLife` as `G.fish`, updated in `updateWorld`).
  - `FISH` holds ten species: body profile, fins, eye, a `paint(P)` recipe for the skin, habitat weights, depth range, schooling, speed, wariness, appetite (`bite`), fight strength (`fight`) and how readily it enters a trap (`trap`). Weight and length follow `kg = k × cm³`.
  - Each species is one `InstancedMesh`: a lofted body with fins and eyes, a 512 × 256 painted canvas skin, and a travelling body wave in the vertex shader (`aSwim` = phase, amplitude, turn bend). Single meshes (`makeFishMesh`) use the same shader with a `uSwim` uniform.
  - `habitatAt(x, z)` classifies water as pool, drop-off, reef, mangrove, flats or lagoon. Schools are spawned 20–75 m from the player by habitat, swim between waypoints that keep their depth, and bolt (`flee`) inside `threat()` (larger when you run, smaller when you crouch or dive). `scare(pos, r)` is used by splashes and gunshots.
  - Fish have a `mode`: `school`, `ctl` (moved by the fishing gear), `hooked`, `trap` (pacing inside a trap) or `gone`. `fishNear`, `detach`, `spawnLoose`, `release`, `steer` and `hitTest` (ray against each fish's body capsule) are for `fishing.js`. A pressure map thins out fish where you've fished a lot.
- `../fishing.js` (`FishingGear`, `G.fishing`): the rod's states (`idle`, `charge`, `flying`, `float`, `approach`, `nibble`, `take`, `fight`, `retrieve`), the float and line, the bite timer, the tension model, spear and arrow catches, traps and the catch log. `Weapons` asks it for the rod model (`makeRod`) and pose offsets (`rodPose`), routes spear thrusts (`spearStrike`) and wet arrows (`arrowHit`), and calls `placeTrap` for the trap ghost. A catch emits `fish:caught` (`species`, `weight`, `method`, `newSpecies`, `speciesCount`, `speciesTotal`, `total`), which unlocks `ACH_FIRST_FISH`, `ACH_ALL_FISH` and `ACH_BIG_FISH` on desktop. The save holds `fishing: { log, baited, traps }`.
- `groundcover.js` (`GroundCover`, `G.cover`): shells, coral, seaweed, pebbles, leaves, twigs, fronds, flowers and vines.
  - `KINDS` lists each one: pieces per tile, tile half-width, size, tints, and `cover(g)`, the chance that a piece stays, from the ground under it (`h`, `land`, `wrack`, `dirt`, `jungle`, `scoria`, `coral`, `grass`, `patchy`).
  - Pieces sit on a tile that wraps around the camera. `settle()` places a piece only when it comes round to new ground, using the terrain mesh's own triangles, and uploads the pieces that belong there. One draw call per kind; they shrink away before the tile's edge. The count follows the vegetation setting, and `grass: false` turns them off.
  - `Footprints` keeps the last 260 prints as quads that multiply the ground's light. Anything that walks can call `track(key, x, z, stride, size)`. Prints near the waterline fade in seconds.
- `clouds.js`: the clouds are drawn inside the scene by `G.clouds.layer`, a quad at the far plane drawn before every other transparent object, so rain, smoke, sparks and birds show in front of them.
- Lightning: `weather.strike(from, distance, angle)` draws a bolt and calls `sky.flash(intensity, x, z)`. The flash lights the clouds, the haze and the ground from that side, and is scaled by the eye's exposure so it doesn't wash out the night. `sky.flashSeen` is the scaled value.
- The sky writes no depth, so a depth of exactly 1 means sky in the post passes. `fitHorizon()` in `main.js` sets `camera.far` from the eye's height, and never less than 1500 m so the volcano is always in view.
- The terrain height texture is RGBA half float: r = height, g = metres outside the reef crest, b = sheltered mangrove water (no surf, brown water). The terrain control map's alpha is coral under water and mangrove mud above it.
- New points of interest are in `data.js` `POIS` with a `region`. Discovering every one emits `poi:discovered` with `count === total`, which unlocks `ACH_EXPLORER` on desktop.

## Conventions

- Meters. Three.js world: +X east, -Z north, +Y up. Sea level y = 0.
- Heading/bearing in radians: 0 = north (-Z), clockwise positive (east = +PI/2).
- GLB models: Blender is Z-up; export with `export_yup=True`. Model **front faces Blender -Y**, which becomes **glTF/Three.js +Z**.
- Every module imports `bus` from `events.js` for cross-module events.

## Blender assets (`web/assets/<name>.glb`, FBX copies in `unreal_export/`)

| file | contents / required node names |
|---|---|
| plane.glb | Single-engine high-wing floatplane (fictional "Coral Air Charters", reg N472SR). Wingspan 14.6 m, length 9.5 m. Origin = center between float keels at float bottom. Nodes: `fuselage`, `wing_l`, `wing_r`, `strut_l`, `strut_r`, `stab_h`, `fin`, `part_rudder` (origin on hinge line), `part_aileron_l` (origin on hinge), `aileron_r`, `engine` (visible engine block), `part_cowling`, `part_propeller` (origin at hub, spins about local +Z), `part_fuel_pump`, `part_magneto`, `part_battery`, `float_l`, `float_r`, `float_struts`, `cockpit_glass` (transparent), `interior`, `nav_light_l` (red emissive), `nav_light_r` (green emissive), `exhaust` (empty/node at exhaust outlet), `cockpit_cam` (empty at pilot eye point) |
| smuggler.glb | 1.8 m humanoid, origin between feet, facing +Z. Segmented rigid parts in a hierarchy, each node origin at its joint: `hips` > `spine` > `chest` > `neck` > `head`; `chest` > `upper_arm_l` > `forearm_l` > `hand_l` (same for `_r`); `hips` > `thigh_l` > `shin_l` > `foot_l` (same for `_r`). Materials named `skin`, `shirt`, `pants`, `vest`, `boots`, `bandana`, `gear`. Empty `hand_r_socket` under `hand_r` for the weapon. |
| boar.glb | Wild boar ~1.4 m long. Nodes `body`, `head`, `leg_fl`, `leg_fr`, `leg_bl`, `leg_br` (origins at hip joints). Facing +Z. |
| crab.glb | Coconut crab ~0.4 m. Facing +Z. |
| rifle.glb, pistol.glb, hatchet.glb, spear.glb, bow.glb, torch.glb | First-person tools/weapons at real scale. Origin at the grip, pointing +Z. Empty `muzzle` at barrel tip (guns), `flame` at torch head. Rifle has separate `magazine` node. |
| palm_a.glb, palm_b.glb | Coconut palms (11–14 m), curved trunks, fronds, coconut cluster node `coconuts`. ≤ 2500 tris each. |
| tree_broadleaf.glb | Jungle canopy tree ~16 m. ≤ 3000 tris. |
| bush.glb, fern.glb | Understory plants. ≤ 600 tris. |
| crate.glb, barrel.glb, jerrycan.glb, workbench.glb, generator.glb, tent.glb | Props. |
| shack.glb, dock.glb, speedboat.glb, bunker.glb, lighthouse.glb, watchtower.glb, fuel_tank.glb | Structures. |

Materials: Principled BSDF only (base color, metallic, roughness, emission, alpha) so they survive glTF. No image textures unless generated and packed (keep each GLB small; total < 6 MB).

## Audio API (`web/js/audio.js`)

```js
export class AudioEngine {
  init()                                  // call from a user gesture; safe to call twice; no-op without Web Audio
  get ready()                             // true once context is running
  setVolumes({ master, music, sfx, ambience, voice })   // 0..1 each
  setListener(pos, forward, up)           // THREE.Vector3-likes, every frame
  setAmbience({ wind, rain, ocean, jungle, storm, cave, underwater })  // 0..1 targets, smoothed internally
  play(name, { position, volume = 1, pitch = 1, distance = 30 } = {}) // one-shot; position optional (2D if absent)
  startLoop(name, opts) -> { setVolume(v), setPitch(p), setPosition(v3), setParam(k, v), stop(fadeSec) }
  setMusic(state)                         // 'menu' | 'explore' | 'tension' | 'combat' | 'storm' | 'victory' | 'none'
  playBuffer(buffer, { position, distance, volume, offset }) -> { stop(fadeSec) }   // a decoded recording on the voice bus
  duck(amount = 0.5, seconds = 1)         // temporarily lower music/ambience (cutscene dialog, explosions)
  suspend() / resume()
}
```
One-shots: `thunder`, `thunder_far`, `gunshot_rifle`, `gunshot_pistol`, `gunshot_far`, `bow_release`, `arrow_hit`, `bullet_impact`, `bullet_whiz`, `ricochet`, `footstep_sand`, `footstep_grass`, `footstep_rock`, `footstep_wood`, `footstep_water`, `swing`, `hit_wood`, `hit_stone`, `hit_flesh`, `hit_metal`, `pickup`, `craft`, `eat`, `drink`, `bandage`, `hurt`, `death`, `splash_small`, `splash_big`, `explosion`, `metal_creak`, `metal_tear`, `reload`, `empty_click`, `repair`, `ui_hover`, `ui_click`, `ui_back`, `ui_open`, `objective`, `heartbeat`, `enemy_alert`, `boar_grunt`, `boar_squeal`, `crab_click`, `jump`, `land`, `gasp`, `fire_ignite`, `engine_start`, `engine_sputter`, `wave_crash`.
Loops: `engine` (params `rpm` 0..1, `throttle` 0..1), `campfire`, `torch`, `waterfall`, `lava`, `generator`, `rain_on_metal`, `wind_cockpit`.

## Voices (`web/js/voice.js`)

- `script.json` holds every line: `id`, `who` (shown in the subtitle), `text`, the voice and its effect, and `note` for the title of a note it reads. The recordings are one file, `web/assets/voice/lines.json` (`{ id: base64 mp3 }`), loaded behind the title screen. If it doesn't load, the game plays with subtitles only.
- `line(id)` is for cutscenes: it speaks at once and returns the line's length, so a shot can be cut to it. `say(id, { prio, delay, ttl, once })` is for play: it waits its turn, and only a line two priority steps higher interrupts. `now(group, ids, every)` rotates a few lines with a cooldown. `note(title, speaker, text)` reads a note, and `bark(agent, id)` plays from where a smuggler stands.
- `hold()` and `release()` pause a line and pick it up where it stopped. `serialize()` saves which once-only lines have been said, and `VoiceOver.guess(save)` works that out for a save made before there were voices.
- The `narrator` setting is `full`, `story` (only lines at `STORY` priority or above) or `off`. Notes, smugglers' shouts and cutscenes always speak.

## Render resolution (`data.js` renderRatios, `main.js` resize, `post.js` ResamplePass)

- The canvas always matches the display (CSS size × devicePixelRatio, capped at 2). `renderer.getPixelRatio()` is that output ratio.
- Everything 3D renders at `G.render.pr` = output ratio × render scale: the scene target, every post pass, the clouds, the water's refraction copy. Size render targets from `post.size` / `G.render`, not from the renderer's pixel ratio.
- The scene is capped at 7680 × 4320 and the GPU's largest texture. `G.render` also holds `w`, `h`, `outW`, `outH` and the scale in effect.
- `ResamplePass` is always last: a 4-tap box filter for supersampling, Catmull-Rom with anti-ringing for upscaling, then RCAS (FidelityFX, MIT) sharpening at display size. At native scale with sharpening off it is disabled.
- Dynamic resolution (`updateDynamicRes`) steps the scale in 0.05s once a second and only while GPU-bound. GPU time comes from `EXT_disjoint_timer_query_webgl2` when present.

## Animals (`web/js/dinos/`)

- `SPECIES` in `species.js` holds every number: health, damage, torpor, speeds, food, loot, saddle, herd sizes and view distance (`lod` is where the lighter meshes start).
- A `.glb` has one skin, one horn-and-claw mesh and one eye mesh, plus `<name>_lod1` and `_lod2`, which reuse the same vertices. All joints have a zero rest rotation; +z is forward. `DinoRig` animates by code (gait, balance, look, graze, bite, roar, sleep, flight) and plants the feet on the terrain.
- An animal's yaw points along (+sin, +cos), the player's along (-sin, -cos): a mount's yaw is the player's yaw + PI.
- `think()` runs a few times a second and picks a state; `act()` moves. `M.findPrey` chooses targets. Hunters keep their target when several enemies shoot at once.
- Damage goes through `takeDamage(amount, from, point, kind, by)`. Kinds: `hit`, `tranq` (+46 torpor), `club` (+26 torpor, a third of the damage), `beast`, `fall`. `ai:killed` and `animal:killed` carry `agent.byBeast` when an animal did it, so they give no experience.
- `closeSkin()` adds fine scales, pores and mud to the skin shader near the camera.
- Animals are saved with everything that isn't default (about 27 KB for 100).

## Building (`web/js/building/`)

- The grid is 3 m (`S`) by 3 m high (`H`). `PIECES` gives each piece's kind (`cell`, `edge`, `roof`, `door`, `free`), strength and colliders. Every copy of a piece is one instance of a shared model.
- `planned` is the piece in the hand, with `ok` and a reason when it can't go there. Nothing can be built at a named place or beside the plane.
- Gables under a roof and the grass cleared from foundations are worked out from the list of pieces; they aren't saved.
- Masonry keeps its per-stone shade in the `color` attribute; `bake()` keeps it only for materials with `vertexColors`.

## Gamepad (`web/js/gamepad.js`)

- `GamepadInput.poll(dt)` runs once per frame before `tick`. In play it writes `input.move` (analog), `input.look` (radians-per-second scale), `input.flight` (roll and pitch), mouse buttons and `input.virtual` key codes. `Input.isDown()` treats virtual keys like held keys.
- Menus are driven through `ui.gamepadNav(action)` and `ui.gamepadMap(dx, dy, dz)`. Title and pause menus receive synthetic Arrow/Enter keys. Synthetic keyboard events are untrusted, and `Input` ignores them so they never move the player.
- `ui.setInputMode('gamepad'|'kbm')` swaps every on-screen prompt between `<kbd>` keys and controller glyphs (`.ik-kb` / `.ik-gp`).
- Rumble listens to `player:hurt`, `weapon:fired`, `player:died`, `plane:installed` and `plane:crashed`.

## UI API (`web/js/ui/ui.js`)

`export function createUI({ root, bus, settings, data })` returns the object below. `root` is `#ui-root` (absolutely positioned over the canvas). The UI owns all DOM, injects its own `<style>` (CSS imported as text: `import css from './ui.css'`), and never touches Three.js.

Methods the game calls:
```js
ui.showScreen(name)        // 'loading' | 'title' | 'game' | 'pause' | 'settings' | 'controls' | 'credits' | 'death' | 'ending' | 'none'
ui.setLoading(progress, text)        // 0..1
ui.setHasSave(bool)                  // shows Continue on the title screen
ui.updateHUD(s)                      // every frame; throttle DOM writes internally
//   s = { health, stamina, food, water, oxygen (0..100), underwater (bool), heat (0..1),
//         heading (rad), markers: [{ id, label, bearing (rad), distance (m), kind: 'objective'|'poi'|'plane'|'enemy' }],
//         clock: { day, hours, minutes }, ammo: { mag, reserve } | null, weaponName,
//         hotbar: [ { id, count, durability (0..1)|null } | null ] x6, activeSlot (0..5 | -1),
//         crosshair: 'default' | 'hit' | 'aim' | 'none', interact: { text, key } | null,
//         progress: { label, value (0..1) } | null,  // gathering/crafting/repair progress bar
//         fps, stealth (0..1 how visible you are), bossBar: { name, value } | null }
ui.notify(text, kind = 'info', icon = null)   // kind: 'item' | 'info' | 'warn' | 'objective' | 'discovery'
ui.subtitle(speaker, text, seconds = 4)       // speaker may be null; respects settings.subtitles
ui.setObjectives([{ id, label, done, progress: '2/7' | null, sub: [{ label, done }] | null }])
ui.damage(intensity 0..1, dirRad | null)      // red vignette + directional indicator
ui.openInventory(model)    // model = { slots: [ { id, count, durability|null } | null ] x24, recipes: [ { id, outId, outCount, cost: {id:n}, canCraft, station, stationOk } ], equippedSlot }
ui.refreshInventory(model) // same shape, while open
ui.openMap(model)          // model = { image: HTMLCanvasElement (top-down island render), worldSize, player: { x, z, heading }, pois: [ { id, name, x, z, discovered, objective, done } ], plane: { x, z } }
ui.closeOverlays()
ui.isOverlayOpen()         // inventory/map/pause/settings open?
ui.showDeath(cause)        // "Shot by a smuggler", "Drowned", "Starved"...
ui.showEnding(stats)       // stats = { days, timePlayed (s), smugglersKilled, partsFound, distanceWalked (m), deaths }
ui.fade(toOpacity, seconds) -> Promise   // full-screen black fade layer
ui.letterbox(on, seconds = 0.8)          // cinematic bars
ui.titleCard(lines, seconds) -> Promise   // centered cutscene text (location/time cards)
ui.flightHUD(s | null)     // s = { airspeed (kt), altitude (ft), heading (rad), throttle 0..1, vs (fpm), exitDistance (m), warning: string|null }
ui.setSettings(settings)   // re-render settings panel values
```

Events the UI emits on `bus`:
```
'ui:newGame'        { difficulty }      'ui:continue'     'ui:resume'      'ui:quitToTitle'
'ui:saveGame'       'ui:settingsChanged' { settings (full object) }       'ui:resetSettings'
'ui:craft'          { recipeId }        'ui:useSlot'      { slot }         'ui:dropSlot' { slot }
'ui:moveSlot'       { from, to }        'ui:selectHotbar' { slot }         'ui:respawn'
'ui:endingDone'     'ui:overlayClosed'  'ui:skipCutscene' 'ui:sound' { name }  // ui sounds -> audio
```
The UI handles its own keys while an overlay is open (Esc closes overlay; Tab closes inventory; M closes map). The game opens them.
