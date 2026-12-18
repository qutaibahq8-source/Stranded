# Characters: credits and licences

All shipped character files (`smuggler_a/b/c.glb`, `boss.glb`, `fp_arms.glb`) were built for STRANDED
from the sources below. Every source is CC0 (public domain) or MIT. No attribution is legally required
for CC0, but thanks to the authors.

## Bodies, clothing and hair: MakeHuman community assets (CC0)

The meshes and textures were assembled with **VRM Avatar Maker** (MIT licence, github.com/ffunch/vrm-avatar-maker),
which packages CC0 MakeHuman / MPFB 2 assets. VRM extensions were stripped, then the meshes were re-rigged,
simplified (LOD1), and their textures were recompressed to at most 1024 px.

| Used for | Item | Author | Licence |
|---|---|---|---|
| all | Base body (low-poly proxy), eyelashes, eyes, skins | MakeHuman team | CC0 |
| all | Eyebrows (eyebrow001-004) | MakeHuman team | CC0 |
| smuggler_a, b; boss | Short hair (short02/03/04) | MakeHuman team | CC0 |
| smuggler_c | "Short, messy" hair | Cortu Johnstone | CC0 |
| smuggler_a | T-shirt (crude t-shirt) | MakeHuman, edited by Elvaerwyn | CC0 |
| smuggler_b | Polo shirt | Namuhekam | CC0 |
| smuggler_c | Tucked T-shirt, wool trousers | MRT (Toigo assets) | CC0 |
| smuggler_a, b | Cargo trousers | Cortu Johnstone | CC0 |
| smuggler_a; boss | Ankle boots | MRT (Toigo assets) | CC0 |
| smuggler_b, c | Shoes 3 | MakeHuman team | CC0 |
| smuggler_b | Goatee | Rehman Polanski | CC0 |
| boss | Viking moustache | Rehman Polanski | CC0 |
| boss | Fedora (cocked) and casual suit 03 | MakeHuman team | CC0 |
| smuggler_a, c; boss | Painted stubble/short beard | VRM Avatar Maker project | CC0 |
| fp_arms | Arms and sleeves cut from a body built the same way | (as above) | CC0 |

## Animation

| Clips | Source | Licence |
|---|---|---|
| walk, run | Mixamo walk/run cycles as shipped in three.js `examples/models/gltf/Soldier.glb` | three.js examples (MIT repo; Mixamo animations) |
| idle, sprint, pistol_aim, pistol_aim_up, pistol_aim_down, pistol_shoot, pistol_reload, hit_chest, hit_head, death; fp_arms grip/relax finger poses | Universal Animation Library, Quaternius | CC0 |

All clips were retargeted to this rig (UE-style bone names) and resampled at 30 fps for STRANDED.
