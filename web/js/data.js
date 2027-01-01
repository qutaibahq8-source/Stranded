// =====================================================================
//  STRANDED — shared game data (single source of truth)
//  World units are meters. +X = east, -Z = north, +Y = up. Sea level y = 0.
//  Heading/bearing: radians, 0 = north (-Z), increases clockwise (east = +PI/2).
// =====================================================================

import VOICE_SET from './voice/set.js';

export const GAME_TITLE = 'STRANDED';
export const ISLAND_NAME = 'Ashfall Island';
export const ISLAND_COORDS = '17°31′S 150°48′W';
export const AIRCRAFT_REG = 'N472SR';
export const AIRCRAFT_CALLSIGN = 'November Four Seven Two Sierra Romeo';
export const SMUGGLER_GANG = 'Red Tide';

export const WORLD = {
  size: 2400,          // terrain patch side length (m), centered on 0,0
  islandRadius: 520,   // mean radius of the original coastline (the new peninsulas reach ~830 m)
  reefRadius: 735,     // barrier reef crest radius off the original coast (it stands farther out off the peninsulas)
  exitRadius: 1500,    // fly beyond this (and above exitAltitude) to escape
  exitAltitude: 120,
  peak: { x: 0, z: -60, height: 248, craterRadius: 62 },
  dayLengthSec: 1200,  // one in-game day = 20 real minutes
  startHour: 7.2,      // dawn after the crash
};

// Points of interest. Positions are authoritative: terrain flattens/shapes around them.
export const POIS = [
  { id: 'crash_lagoon',   name: 'Crash Lagoon',      x:   40, z:  540, radius: 90,  desc: 'Where the storm put you down. The wreck drifts in the shallows.' },
  { id: 'rudder_site',    name: 'Broken Canopy',     x: -230, z:  250, radius: 45,  desc: 'Snapped branches and torn fabric. Something fell out of the sky here.' },
  { id: 'waterfall',      name: 'Silver Falls',      x: -395, z:   70, radius: 60,  desc: 'Fresh water pours off the basalt cliffs into a deep pool.' },
  { id: 'bunker',         name: 'Bunker 7',          x: -320, z: -300, radius: 55,  desc: 'A concrete gun emplacement left behind in 1943. The Red Tide uses it now.' },
  { id: 'fuel_depot',     name: 'North Strip Depot', x:  -40, z: -400, radius: 65,  desc: 'An overgrown airstrip. Fuel drums, generators, and armed guards.' },
  { id: 'lighthouse',     name: 'Lighthouse Point',  x:  270, z: -430, radius: 50,  desc: 'A dead lighthouse on the northern cliffs. Snipers keep watch from the gallery.' },
  { id: 'caldera',        name: 'The Caldera',       x:    0, z:  -60, radius: 70,  desc: 'The volcano is not asleep. Sulfur vents, heat, and a lava pool.' },
  { id: 'smugglers_cove', name: "Smugglers' Cove",   x:  470, z:   60, radius: 85,  desc: 'The Red Tide base. A dock, boats, and your propeller on their workbench.' },
  // the new land: optional places with supplies, weapons and the island's history
  { id: 'copra_estate',   name: 'Old Copra Estate',  x:  575, z:  340, radius: 80,  region: 'plantation', desc: 'Rows of planted coconut palms and a manager’s house the jungle is taking back.' },
  { id: 'radio_ridge',    name: 'Radio Ridge',       x:  600, z: -266, radius: 60,  region: 'ridge', desc: 'A relay mast on the eastern headland. The Red Tide listens to the patrol boats from here.' },
  { id: 'stilt_village',  name: 'Stilt Village',     x: -602, z:  324, radius: 70,  region: 'mangroves', desc: 'Fishermen’s huts on poles over the mangrove mud, empty since the smugglers came.' },
  { id: 'trawler_wreck',  name: 'Kaimana Maru',      x: -716, z:  372, radius: 45,  region: 'mangroves', desc: 'A rusting tuna boat driven into the mangroves by a cyclone.' },
  { id: 'motu_iti',       name: 'Motu Iti',          x:  880, z:  305, radius: 70,  region: 'motu', desc: 'A sand islet on the reef. A wartime flying boat lies in the shallows beside it.' },
];

// ---------------------------------------------------------------------
//  Items. icon = key into the UI icon set (inline SVG drawn by ui/icons.js)
//  equip: viewmodel / weapon id. consumable: stat deltas applied on use.
// ---------------------------------------------------------------------
export const ITEMS = {
  // resources
  wood:        { name: 'Wood', weight: 0.5,          icon: 'wood',       stack: 50, desc: 'Driftwood and branches. Burns well.' },
  stone:       { name: 'Stone', weight: 0.8,         icon: 'stone',      stack: 50, desc: 'Basalt and coral stone.' },
  fiber:       { name: 'Plant Fiber', weight: 0.05,   icon: 'fiber',      stack: 60, desc: 'Twisted into cord, it holds things together.' },
  scrap:       { name: 'Scrap Metal', weight: 0.8,   icon: 'scrap',      stack: 40, desc: 'Torn metal from the airframe. Good for tool heads.' },
  hide:        { name: 'Hide', weight: 0.4,          icon: 'hide',       stack: 20, desc: 'Tough skin. Cut into straps, it makes saddles and water skins.' },
  // food & water
  coconut:     { name: 'Coconut', weight: 0.7,       icon: 'coconut',    stack: 10, consumable: { food: 10, water: 18 }, desc: 'Water and meat in one shell.' },
  berries:     { name: 'Wild Berries', weight: 0.05,  icon: 'berries',    stack: 20, consumable: { food: 6, water: 3 }, desc: 'Sweet and sour. Probably safe.' },
  raw_meat:    { name: 'Raw Meat', weight: 0.4,      icon: 'meat_raw',   stack: 10, consumable: { food: 8, health: -8 }, desc: 'Cook it first unless you like parasites.' },
  cooked_meat: { name: 'Cooked Meat', weight: 0.3,   icon: 'meat_cooked',stack: 10, consumable: { food: 38, health: 6 }, desc: 'Charred, smoky, filling.' },
  raw_fish:    { name: 'Raw Fish', weight: 0.3,      icon: 'fish_raw',   stack: 20, consumable: { food: 9, water: 2, health: -2 }, desc: 'Fillets from your catch. Better cooked, but it will keep you going.' },
  cooked_fish: { name: 'Cooked Fish', weight: 0.25,   icon: 'fish_cooked',stack: 20, consumable: { food: 24, health: 4 }, desc: 'Flaky white flesh, smoked over the fire.' },
  bait:        { name: 'Cut Bait', weight: 0.05,      icon: 'bait',       stack: 30, desc: 'Strips of fish or meat. On the hook when you cast, it brings bites twice as fast and bigger fish.' },
  canned_food: { name: 'Canned Beans', weight: 0.4,  icon: 'can',        stack: 10, consumable: { food: 30, water: 4 }, desc: 'Smuggler rations.' },
  bottled_water:{ name: 'Bottled Water', weight: 0.5,icon: 'bottle',     stack: 10, consumable: { water: 45 }, desc: 'Clean, sealed, priceless.' },
  flask:       { name: 'Water Flask', weight: 0.6,   icon: 'flask',      stack: 1, uses: 4, consumable: { water: 30 }, desc: 'Refill at fresh water. 4 drinks when full.' },
  // from the animals
  feather:     { name: 'Feather', weight: .01,        icon: 'feather',    stack: 60, desc: 'From a raptor or a dodo. Makes arrows fly straight.' },
  bone:        { name: 'Bone', weight: .4,            icon: 'bone',       stack: 30, desc: 'Heavy and hard. Good for clubs.' },
  prime_meat:  { name: 'Prime Meat', weight: .6,      icon: 'meat_prime', stack: 10, consumable: { food: 12, health: -8 }, desc: 'The best cut of a large animal. Hunters will do almost anything for it.' },
  cooked_prime:{ name: 'Cooked Prime Meat', weight: .5, icon: 'meat_cooked', stack: 10, consumable: { food: 70, health: 18 }, desc: 'A feast.' },
  rex_tooth:   { name: 'Tyrannosaur Tooth', weight: .5, icon: 'tooth',    stack: 5,  desc: 'As long as your hand, serrated like a saw. Proof that you lived.' },
  // from the ground
  ore:         { name: 'Iron Ore', weight: 1,         icon: 'ore',        stack: 40, desc: 'Rust-red veins in the basalt of the highlands. A pickaxe gets it out, a forge turns it into iron.' },
  ingot:       { name: 'Iron Ingot', weight: .9,      icon: 'ingot',      stack: 40, desc: 'Smelted at the forge.' },
  sedative:    { name: 'Sedative', weight: .1,        icon: 'sedative',   stack: 30, desc: 'Night-berry juice boiled to a syrup. Keeps an animal asleep, or tips an arrow.' },
  // more ammunition, tools
  tranq_arrow: { name: 'Sedative Arrow', weight: .08, icon: 'tranq_arrow',stack: 30, desc: 'Little damage, but each one brings an animal closer to sleep. Press R with the bow to change arrows.' },
  club:        { name: 'Club', weight: 3,             icon: 'club',       stack: 1, equip: 'club',    durability: 120, desc: 'Knocks animals out instead of killing them.' },
  pickaxe:     { name: 'Stone Pickaxe', weight: 2.6,  icon: 'pickaxe',    stack: 1, equip: 'pickaxe', durability: 130, desc: 'Breaks rock. The only way to get iron ore.' },
  iron_pickaxe:{ name: 'Iron Pickaxe', weight: 3.2,   icon: 'pickaxe',    stack: 1, equip: 'iron_pickaxe', durability: 420, desc: 'Twice the ore and stone with every blow.' },
  iron_axe:    { name: 'Iron Axe', weight: 3,         icon: 'hatchet',    stack: 1, equip: 'iron_axe', durability: 420, desc: 'Fells a palm in a few strokes.' },
  // saddles
  saddle_raptor: { name: 'Utahraptor Saddle', weight: 6,       icon: 'saddle', stack: 1, saddle: 'raptor', desc: 'Light and narrow. Fast country.' },
  saddle_para:   { name: 'Parasaurolophus Saddle', weight: 8,  icon: 'saddle', stack: 1, saddle: 'para',   desc: 'A good first mount: quick, gentle, and it wades deep water.' },
  saddle_trike:  { name: 'Triceratops Saddle', weight: 12,     icon: 'saddle', stack: 1, saddle: 'trike',  desc: 'Shakes wood and berries out of the jungle as it goes.' },
  saddle_ptera:  { name: 'Pteranodon Saddle', weight: 6,       icon: 'saddle', stack: 1, saddle: 'ptera',  desc: 'Straps, a prayer and a very long way down.' },
  saddle_rex:    { name: 'Tyrannosaurus Saddle', weight: 18,   icon: 'saddle', stack: 1, saddle: 'rex',    desc: 'Nobody has ever made one of these before.' },
  saddle_bronto: { name: 'Brontosaurus Saddle', weight: 24,    icon: 'saddle', stack: 1, saddle: 'bronto', desc: 'A seat on a walking hill.' },
  // things to build with
  wood_foundation: { name: 'Wooden Foundation', weight: 6, icon: 'b_foundation', stack: 20, build: 'foundation', tier: 'wood', desc: 'The start of every house. Snaps to other foundations.' },
  wood_wall:       { name: 'Wooden Wall', weight: 3,       icon: 'b_wall',       stack: 20, build: 'wall',       tier: 'wood', desc: 'Stands on the edge of a foundation or a ceiling.' },
  wood_doorway:    { name: 'Wooden Doorway', weight: 3,    icon: 'b_doorway',    stack: 20, build: 'doorway',    tier: 'wood', desc: 'A wall with room for a door.' },
  wood_door:       { name: 'Wooden Door', weight: 2,       icon: 'b_door',       stack: 10, build: 'door',       tier: 'wood', desc: 'Fits a doorway. Press E to open and close it.' },
  wood_window:     { name: 'Wooden Window', weight: 3,     icon: 'b_window',     stack: 20, build: 'window',     tier: 'wood', desc: 'A wall with a shuttered opening to shoot from.' },
  wood_ceiling:    { name: 'Wooden Ceiling', weight: 5,    icon: 'b_ceiling',    stack: 20, build: 'ceiling',    tier: 'wood', desc: 'A floor for the next storey, or a flat roof.' },
  wood_roof:       { name: 'Thatched Roof', weight: 4,     icon: 'b_roof',       stack: 20, build: 'roof',       tier: 'wood', desc: 'Palm thatch on poles. Two of them meet at the ridge.' },
  wood_stairs:     { name: 'Wooden Stairs', weight: 5,     icon: 'b_stairs',     stack: 10, build: 'stairs',     tier: 'wood', desc: 'Up to the next floor.' },
  wood_railing:    { name: 'Wooden Railing', weight: 1.5,  icon: 'b_railing',    stack: 20, build: 'railing',    tier: 'wood', desc: 'Keeps you from walking off the edge.' },
  stone_foundation:{ name: 'Stone Foundation', weight: 14, icon: 'b_foundation', stack: 20, build: 'foundation', tier: 'stone', desc: 'Basalt and lime. Very little on this island can knock it down.' },
  stone_wall:      { name: 'Stone Wall', weight: 9,        icon: 'b_wall',       stack: 20, build: 'wall',       tier: 'stone', desc: 'Raptors break their teeth on it.' },
  stone_doorway:   { name: 'Stone Doorway', weight: 8,     icon: 'b_doorway',    stack: 20, build: 'doorway',    tier: 'stone', desc: 'A stone wall with room for a door.' },
  stone_window:    { name: 'Stone Window', weight: 8,      icon: 'b_window',     stack: 20, build: 'window',     tier: 'stone', desc: 'A stone wall with a narrow opening.' },
  stone_ceiling:   { name: 'Stone Ceiling', weight: 11,    icon: 'b_ceiling',    stack: 20, build: 'ceiling',    tier: 'stone', desc: 'A slab on beams.' },
  spikes:          { name: 'Wooden Spikes', weight: 4,     icon: 'b_spikes',     stack: 20, build: 'spikes',     tier: 'wood', desc: 'Sharpened stakes. Animals that run into them are hurt.' },
  chest:           { name: 'Storage Chest', weight: 5,     icon: 'b_chest',      stack: 5,  build: 'chest',      desc: 'Thirty places for what you cannot carry.' },
  bed:             { name: 'Bed', weight: 4,               icon: 'b_bed',        stack: 3,  build: 'bed',        desc: 'Wake up here after you die. Sleep through the night when nothing is near.' },
  workbench:       { name: 'Workbench', weight: 10,        icon: 'b_bench',      stack: 3,  build: 'workbench',  desc: 'For saddles and iron tools.' },
  forge:           { name: 'Forge', weight: 20,            icon: 'b_forge',      stack: 3,  build: 'forge',      desc: 'Smelts ore into iron. Burns wood.' },
  // medical
  bandage:     { name: 'Bandage', weight: 0.1,       icon: 'bandage',    stack: 10, consumable: { health: 25 }, desc: 'Stops the bleeding.' },
  medkit:      { name: 'Field Medkit', weight: 0.8,  icon: 'medkit',     stack: 5,  consumable: { health: 70 }, desc: 'Gauze, antiseptic, painkillers.' },
  // ammo
  arrow:       { name: 'Arrow', weight: 0.08,         icon: 'arrow',      stack: 30, desc: 'Fire-hardened shaft, stone tip.' },
  ammo_pistol: { name: '9mm Rounds', weight: 0.012,    icon: 'ammo_pistol',stack: 120, desc: 'For the pistol.' },
  ammo_rifle:  { name: '7.62mm Rounds', weight: 0.025, icon: 'ammo_rifle', stack: 180, desc: 'For the rifle.' },
  // tools & weapons
  hatchet:     { name: 'Hatchet', weight: 1.6,       icon: 'hatchet',    stack: 1, equip: 'hatchet', durability: 150, desc: 'A salvaged steel head on a fresh haft. Chops wood, cracks stone, splits skulls.' },
  spear:       { name: 'Spear', weight: 1.8,         icon: 'spear',      stack: 1, equip: 'spear',   durability: 100, desc: 'Long reach. Good for boar and fish.' },
  bow:         { name: 'Bow', weight: 1.5,           icon: 'bow',        stack: 1, equip: 'bow', ammo: 'arrow', desc: 'Silent. Hold to draw, release to fire.' },
  pistol:      { name: 'Pistol', weight: 1.1,        icon: 'pistol',     stack: 1, equip: 'pistol', ammo: 'ammo_pistol', mag: 12, desc: '9mm sidearm taken from a smuggler.' },
  rifle:       { name: 'Bolt-Action Rifle', weight: 4, icon: 'rifle',  stack: 1, equip: 'rifle',  ammo: 'ammo_rifle',  mag: 5, desc: 'Five rounds, worked by hand. Loud, slow and deadly accurate.' },
  torch:       { name: 'Torch', weight: 0.5,         icon: 'torch',      stack: 5, equip: 'torch', durability: 360, desc: 'Burns for six minutes.' },
  fishing_rod: { name: 'Fishing Rod', weight: 1.2,   icon: 'fishing_rod',stack: 1, equip: 'rod', durability: 80, desc: 'A bamboo pole, a tin-can reel and a hook filed from airframe scrap. Hold to cast, strike when the float goes under, reel between runs.' },
  fish_trap:   { name: 'Fish Trap', weight: 2,     icon: 'fish_trap',  stack: 3, placeable: 'fish_trap', desc: 'A woven basket with a funnel mouth. Set it in knee-deep water and small fish find their way in.' },
  campfire:    { name: 'Campfire Kit', weight: 3,  icon: 'campfire',   stack: 5, placeable: 'campfire', desc: 'Place to cook food and set a respawn point.' },
  // key items
  toolbox:     { name: "Pilot's Toolbox", weight: 5, icon: 'toolbox',  stack: 1, key: true, desc: 'Wrenches, safety wire, rivets. Needed for every repair.' },
  flare_gun:   { name: 'Flare Pistol', weight: 0.9,  icon: 'flare',      stack: 1, key: true, desc: 'One flare left. Save it.' },
  // plane parts (key items)
  part_cowling:   { name: 'Engine Cowling', weight: 9, icon: 'part_cowling',   stack: 1, part: true, desc: 'Aluminum engine cover, dented but usable.' },
  part_rudder:    { name: 'Rudder', weight: 8,         icon: 'part_rudder',    stack: 1, part: true, desc: 'Yaw control. You cannot fly without it.' },
  part_aileron:   { name: 'Left Aileron', weight: 6,   icon: 'part_aileron',   stack: 1, part: true, desc: 'Roll control surface from the left wing.' },
  part_fuel_pump: { name: 'Fuel Pump', weight: 4,      icon: 'part_fuel_pump', stack: 1, part: true, desc: 'Engine-driven fuel pump.' },
  part_magneto:   { name: 'Magneto', weight: 5,        icon: 'part_magneto',   stack: 1, part: true, desc: 'Ignition. No spark, no engine.' },
  part_battery:   { name: 'Battery', weight: 12,        icon: 'part_battery',   stack: 1, part: true, desc: '24V aircraft battery. Still holds a charge.' },
  part_propeller: { name: 'Propeller', weight: 20,      icon: 'part_propeller', stack: 1, part: true, desc: 'Three-blade constant-speed prop.' },
  fuel_can:       { name: 'Avgas Can', weight: 15,      icon: 'fuel_can',       stack: 3, part: true, desc: '20 liters of 100LL aviation fuel.' },
};

// Hotbar = first 6 inventory slots. Inventory has 36 slots total.
export const INVENTORY_SLOTS = 36;
export const HOTBAR_SLOTS = 6;

// ---------------------------------------------------------------------
//  Crafting. station: null = anywhere, 'campfire' = within 4 m of a lit campfire.
// ---------------------------------------------------------------------
export const RECIPES = [
  { id: 'hatchet',     out: { id: 'hatchet', count: 1 },     cost: { wood: 2, scrap: 1, fiber: 3 }, station: null, time: 2.0, group: 'tools' },
  { id: 'spear',       out: { id: 'spear', count: 1 },       cost: { wood: 4, stone: 1, fiber: 3 }, station: null, time: 2.0, group: 'tools' },
  { id: 'torch',       out: { id: 'torch', count: 1 },       cost: { wood: 2, fiber: 2 },           station: null, time: 1.0, group: 'survival' },
  { id: 'bandage',     out: { id: 'bandage', count: 2 },     cost: { fiber: 5 },                     station: null, time: 1.5, group: 'survival' },
  { id: 'campfire',    out: { id: 'campfire', count: 1 },    cost: { wood: 6, stone: 5 },            station: null, time: 2.5, group: 'survival' },
  { id: 'bow',         out: { id: 'bow', count: 1 },         cost: { wood: 5, fiber: 8, hide: 1 },   station: null, time: 3.0, group: 'tools' },
  { id: 'arrow',       out: { id: 'arrow', count: 5 },       cost: { wood: 2, stone: 1, fiber: 2 },  station: null, time: 1.5, group: 'tools' },
  { id: 'flask',       out: { id: 'flask', count: 1 },       cost: { hide: 2, fiber: 3 },            station: null, time: 2.0, group: 'survival' },
  { id: 'cooked_meat', out: { id: 'cooked_meat', count: 1 }, cost: { raw_meat: 1 },                  station: 'campfire', time: 3.0, group: 'food' },
  { id: 'fishing_rod', out: { id: 'fishing_rod', count: 1 }, cost: { wood: 3, fiber: 6, scrap: 1 },  station: null, time: 2.5, group: 'food' },
  { id: 'fish_trap',   out: { id: 'fish_trap', count: 1 },   cost: { wood: 6, fiber: 10 },           station: null, time: 3.0, group: 'food' },
  { id: 'bait',        out: { id: 'bait', count: 4 },        cost: { raw_fish: 1 },                  station: null, time: 1.0, group: 'food' },
  { id: 'bait_meat',   out: { id: 'bait', count: 4 },        cost: { raw_meat: 1 },                  station: null, time: 1.0, group: 'food' },
  { id: 'cooked_fish', out: { id: 'cooked_fish', count: 1 }, cost: { raw_fish: 1 },                  station: 'campfire', time: 2.5, group: 'food' },
  // --- tools for the age of reptiles (`station`: workbench and forge have to be built first)
  { id: 'pickaxe',      out: { id: 'pickaxe', count: 1 },      cost: { wood: 3, stone: 4, fiber: 4 }, station: null, time: 2.0, group: 'tools' },
  { id: 'club',         out: { id: 'club', count: 1 },         cost: { wood: 5, stone: 2, fiber: 5 }, station: null, time: 2.0, group: 'tools' },
  { id: 'sedative',     out: { id: 'sedative', count: 2 },     cost: { berries: 8, fiber: 4 },        station: 'campfire', time: 2.0, group: 'taming' },
  { id: 'tranq_arrow',  out: { id: 'tranq_arrow', count: 3 },  cost: { arrow: 3, sedative: 1 },       station: null, time: 1.5, group: 'taming' },
  { id: 'feather_arrow',out: { id: 'arrow', count: 10 },       cost: { wood: 3, stone: 1, feather: 3 }, station: null, time: 1.5, group: 'tools' },
  { id: 'cooked_prime', out: { id: 'cooked_prime', count: 1 }, cost: { prime_meat: 1 },               station: 'campfire', time: 3.5, group: 'food' },
  { id: 'workbench',    out: { id: 'workbench', count: 1 },    cost: { wood: 24, stone: 8, fiber: 12 }, station: null, time: 4, group: 'base' },
  { id: 'forge',        out: { id: 'forge', count: 1 },        cost: { stone: 40, wood: 10, hide: 4 }, station: null, time: 5, group: 'base' },
  { id: 'ingot',        out: { id: 'ingot', count: 1 },        cost: { ore: 2, wood: 1 },             station: 'forge', time: 2, group: 'iron' },
  { id: 'scrap_ingot',  out: { id: 'ingot', count: 1 },        cost: { scrap: 3, wood: 1 },           station: 'forge', time: 2, group: 'iron' },
  { id: 'iron_pickaxe', out: { id: 'iron_pickaxe', count: 1 }, cost: { ingot: 5, wood: 4, hide: 3 },  station: 'workbench', time: 4, group: 'iron' },
  { id: 'iron_axe',     out: { id: 'iron_axe', count: 1 },     cost: { ingot: 5, wood: 4, hide: 3 },  station: 'workbench', time: 4, group: 'iron' },
  { id: 'ammo_pistol',  out: { id: 'ammo_pistol', count: 12 }, cost: { ingot: 1, scrap: 1, fiber: 2 }, station: 'workbench', time: 3, group: 'iron' },
  { id: 'ammo_rifle',   out: { id: 'ammo_rifle', count: 6 },   cost: { ingot: 2, scrap: 1, fiber: 2 }, station: 'workbench', time: 3, group: 'iron' },
  { id: 'saddle_para',  out: { id: 'saddle_para', count: 1 },  cost: { hide: 14, fiber: 24, wood: 6 }, station: null, time: 5, group: 'saddles' },
  { id: 'saddle_raptor',out: { id: 'saddle_raptor', count: 1 }, cost: { hide: 20, fiber: 30, wood: 8 }, station: 'workbench', time: 5, group: 'saddles' },
  { id: 'saddle_trike', out: { id: 'saddle_trike', count: 1 }, cost: { hide: 32, fiber: 40, wood: 16 }, station: 'workbench', time: 6, group: 'saddles' },
  { id: 'saddle_ptera', out: { id: 'saddle_ptera', count: 1 }, cost: { hide: 30, fiber: 50, feather: 16 }, station: 'workbench', time: 6, group: 'saddles' },
  { id: 'saddle_rex',   out: { id: 'saddle_rex', count: 1 },   cost: { hide: 70, fiber: 80, ingot: 16, bone: 10 }, station: 'workbench', time: 8, group: 'saddles' },
  { id: 'saddle_bronto',out: { id: 'saddle_bronto', count: 1 }, cost: { hide: 90, fiber: 120, wood: 60, ingot: 12 }, station: 'workbench', time: 8, group: 'saddles' },
  { id: 'wood_foundation', out: { id: 'wood_foundation', count: 1 }, cost: { wood: 14, fiber: 4 }, station: null, time: 1, group: 'base' },
  { id: 'wood_wall',       out: { id: 'wood_wall', count: 1 },       cost: { wood: 8, fiber: 4 },  station: null, time: 1, group: 'base' },
  { id: 'wood_doorway',    out: { id: 'wood_doorway', count: 1 },    cost: { wood: 7, fiber: 4 },  station: null, time: 1, group: 'base' },
  { id: 'wood_door',       out: { id: 'wood_door', count: 1 },       cost: { wood: 6, fiber: 3 },  station: null, time: 1, group: 'base' },
  { id: 'wood_window',     out: { id: 'wood_window', count: 1 },     cost: { wood: 8, fiber: 5 },  station: null, time: 1, group: 'base' },
  { id: 'wood_ceiling',    out: { id: 'wood_ceiling', count: 1 },    cost: { wood: 12, fiber: 5 }, station: null, time: 1, group: 'base' },
  { id: 'wood_roof',       out: { id: 'wood_roof', count: 1 },       cost: { wood: 5, fiber: 14 }, station: null, time: 1, group: 'base' },
  { id: 'wood_stairs',     out: { id: 'wood_stairs', count: 1 },     cost: { wood: 14, fiber: 4 }, station: null, time: 1, group: 'base' },
  { id: 'wood_railing',    out: { id: 'wood_railing', count: 1 },    cost: { wood: 4, fiber: 2 },  station: null, time: 1, group: 'base' },
  { id: 'chest',           out: { id: 'chest', count: 1 },           cost: { wood: 16, fiber: 8 }, station: null, time: 2, group: 'base' },
  { id: 'bed',             out: { id: 'bed', count: 1 },             cost: { wood: 10, fiber: 20, hide: 4 }, station: null, time: 2, group: 'base' },
  { id: 'spikes',          out: { id: 'spikes', count: 1 },          cost: { wood: 9, fiber: 3 },  station: null, time: 1, group: 'base' },
  { id: 'stone_foundation',out: { id: 'stone_foundation', count: 1 },cost: { stone: 24, wood: 6, fiber: 4 }, station: null, time: 1, group: 'base' },
  { id: 'stone_wall',      out: { id: 'stone_wall', count: 1 },      cost: { stone: 16, wood: 3, fiber: 2 }, station: null, time: 1, group: 'base' },
  { id: 'stone_doorway',   out: { id: 'stone_doorway', count: 1 },   cost: { stone: 14, wood: 4, fiber: 2 }, station: null, time: 1, group: 'base' },
  { id: 'stone_window',    out: { id: 'stone_window', count: 1 },    cost: { stone: 15, wood: 4, fiber: 2 }, station: null, time: 1, group: 'base' },
  { id: 'stone_ceiling',   out: { id: 'stone_ceiling', count: 1 },   cost: { stone: 20, wood: 8, fiber: 4 }, station: null, time: 1, group: 'base' },
];

// ---------------------------------------------------------------------
//  Levels. Everything you do earns experience; every level gives one point for the body and some for blueprints.
//  Recipes that are not listed in BLUEPRINTS are known from the start.
// ---------------------------------------------------------------------
export const MAX_LEVEL = 60;
export const xpForLevel = (L) => Math.round(34 * Math.pow(L, 1.42));           // from level L to L + 1
export const blueprintPoints = (L) => 5 + Math.floor(L / 3);                    // given on reaching level L
export const PLAYER_STATS = {
  health:  { name: 'Health',   icon: 'health',   per: 10, unit: '',  desc: 'How much you can take.' },
  stamina: { name: 'Stamina',  icon: 'stamina',  per: 10, unit: '',  desc: 'Sprinting, swimming, swinging.' },
  oxygen:  { name: 'Lungs',    icon: 'oxygen',   per: 20, unit: '',  desc: 'Time under water.' },
  food:    { name: 'Food',     icon: 'food',     per: 10, unit: '',  desc: 'How long a meal lasts.' },
  water:   { name: 'Water',    icon: 'water',    per: 10, unit: '',  desc: 'How long a drink lasts.' },
  weight:  { name: 'Carrying', icon: 'weight',   per: 12, unit: 'kg', desc: 'What you can carry before it slows you down.' },
  melee:   { name: 'Strength', icon: 'club',     per: 5,  unit: '%', desc: 'Harder blows, more from every harvest.' },
  speed:   { name: 'Speed',    icon: 'boot',     per: 1.5, unit: '%', desc: 'Walking and running.' },
};
export const BASE_CARRY = 110;
export const BLUEPRINTS = {
  club: [2, 3], sedative: [3, 4], tranq_arrow: [5, 6], feather_arrow: [4, 3], cooked_prime: [3, 2],
  wood_foundation: [2, 3], wood_wall: [2, 3], wood_doorway: [3, 3], wood_door: [3, 2], wood_window: [4, 3], wood_ceiling: [4, 4], wood_roof: [5, 4], wood_stairs: [5, 4], wood_railing: [4, 2], spikes: [6, 5],
  chest: [3, 4], bed: [4, 4], workbench: [5, 6], forge: [8, 10], ingot: [8, 3], scrap_ingot: [8, 2], iron_pickaxe: [10, 9], iron_axe: [10, 9], ammo_pistol: [11, 8], ammo_rifle: [13, 10],
  saddle_para: [6, 8], saddle_raptor: [9, 10], saddle_trike: [12, 12], saddle_ptera: [15, 16], saddle_rex: [22, 26], saddle_bronto: [26, 30],
  stone_foundation: [11, 7], stone_wall: [11, 7], stone_doorway: [12, 6], stone_window: [12, 6], stone_ceiling: [14, 8],
};
export const RECIPE_GROUPS = { survival: 'Survival', food: 'Food', tools: 'Tools', taming: 'Taming', saddles: 'Saddles', base: 'Base', iron: 'Iron' };
export const STATIONS = { campfire: 'a campfire', workbench: 'a workbench', forge: 'a forge' };

// ---------------------------------------------------------------------
//  Plane repair. node = name of the node inside plane.glb that is hidden
//  while the part is missing and shown once installed.
// ---------------------------------------------------------------------
export const PLANE_PARTS = [
  { id: 'part_cowling',   count: 1, node: 'part_cowling',   poi: 'crash_lagoon',   hint: 'Torn off on impact. Search the shallows near the wreck.' },
  { id: 'part_rudder',    count: 1, node: 'part_rudder',    poi: 'rudder_site',    hint: 'Ripped away over the jungle in the storm.' },
  { id: 'part_battery',   count: 1, node: 'part_battery',   poi: 'waterfall',      hint: 'The smugglers stashed it in the cave behind the falls.' },
  { id: 'part_fuel_pump', count: 1, node: 'part_fuel_pump', poi: 'bunker',         hint: 'Taken to Bunker 7 for resale.' },
  { id: 'part_magneto',   count: 1, node: 'part_magneto',   poi: 'caldera',        hint: 'Hidden in the smugglers’ cache inside the caldera.' },
  { id: 'part_aileron',   count: 1, node: 'part_aileron_l', poi: 'lighthouse',     hint: 'Torn from the left wing. Something glints on the northern cliffs.' },
  { id: 'part_propeller', count: 1, node: 'part_propeller', poi: 'smugglers_cove', hint: 'On a workbench at Smugglers’ Cove.' },
  { id: 'fuel_can',       count: 3, node: null,             poi: 'fuel_depot',     hint: 'The tanks are dry. The North Strip Depot has avgas.' },
];

// Objective chain. The game advances these; the UI just renders the list.
export const OBJECTIVES = {
  find_wreck:   'Find the plane',
  search_wreck: 'Search the wreck for the toolbox',
  recover:      'Recover the missing parts',
  refuel:       'Refuel the plane',
  repair:       'Install the parts on the plane',
  escape:       'Take off and fly out past the reef',
};

export const DIFFICULTIES = {
  survivor: { name: 'Survivor', desc: 'Forgiving. Slower hunger and thirst, weaker smugglers.', drain: 0.6, enemyDamage: 0.55, enemyAccuracy: 0.7 },
  castaway: { name: 'Castaway', desc: 'The intended experience.',                                    drain: 1.0, enemyDamage: 1.0,  enemyAccuracy: 1.0 },
  hardcore: { name: 'Hardcore', desc: 'Brutal needs, lethal enemies, no HUD markers.',              drain: 1.5, enemyDamage: 1.6,  enemyAccuracy: 1.25 },
};

// ---------------------------------------------------------------------
//  Settings. Persisted to localStorage under "stranded.settings.v1".
// ---------------------------------------------------------------------
export const QUALITY_PRESETS = {
  low:    { renderScale: 0.75, shadows: false, shadowRes: 1024, bloom: false, antialias: 'none', vegetation: 0.35, viewDistance: 900,  water: 'low',  grass: false, clouds: 'off', ao: false },
  medium: { renderScale: 1.0,  shadows: true,  shadowRes: 1024, bloom: true,  antialias: 'fxaa', vegetation: 0.6,  viewDistance: 1400, water: 'high', grass: true, clouds: 'low', ao: true },
  high:   { renderScale: 1.0,  shadows: true,  shadowRes: 2048, bloom: true,  antialias: 'smaa', vegetation: 0.85, viewDistance: 2200, water: 'high', grass: true, clouds: 'high', ao: true },
  ultra:  { renderScale: 1.0,  shadows: true,  shadowRes: 4096, bloom: true,  antialias: 'smaa', vegetation: 1.0,  viewDistance: 3200, water: 'high', grass: true, clouds: 'ultra', ao: true },
  // Ultra rendered at 1.5x the screen in each direction and averaged down (2.25x the pixels).
  cinematic: { renderScale: 1.5, shadows: true, shadowRes: 4096, bloom: true,  antialias: 'smaa', vegetation: 1.0,  viewDistance: 3200, water: 'high', grass: true, clouds: 'ultra', ao: true },
};

// ---------------------------------------------------------------------
//  Render resolution. The canvas always matches the display (device
//  pixels, at most 2 per CSS pixel). renderScale multiplies that for the
//  3D scene: below 1 the scene is upscaled to the display with sharpening,
//  above 1 it is supersampled and averaged down. The scene is never larger
//  than 8K UHD (7680 x 4320) or the GPU's largest texture.
// ---------------------------------------------------------------------
export const RENDER_SCALE_MIN = 0.5, RENDER_SCALE_MAX = 2.0;
export const MAX_RENDER_PIXELS = 7680 * 4320;
export function renderRatios(w, h, scale, maxTex = 16384) {
  const out = Math.min(globalThis.devicePixelRatio || 1, 2);
  let pr = out * Math.min(RENDER_SCALE_MAX, Math.max(RENDER_SCALE_MIN, +scale || 1));
  const px = w * h * pr * pr;
  if (px > MAX_RENDER_PIXELS) pr *= Math.sqrt(MAX_RENDER_PIXELS / px);
  pr = Math.min(pr, maxTex / Math.max(1, w, h));
  return { out, pr, w: Math.round(w * pr), h: Math.round(h * pr), outW: Math.round(w * out), outH: Math.round(h * out) };
}
// "3840×2160 4K" (the name of a standard height within 3%)
export function resolutionLabel(w, h) {
  const names = [[4320, '8K'], [2880, '5K'], [2160, '4K'], [1440, 'QHD'], [1080, 'FHD'], [720, 'HD']];
  const n = names.find(([sh]) => Math.abs(h - sh) / sh < 0.03);
  return `${w}×${h}${n ? ' ' + n[1] : ''}`;
}

export const DEFAULT_SETTINGS = {
  // graphics
  quality: 'high',          // 'low' | 'medium' | 'high' | 'ultra' | 'cinematic' | 'custom'
  renderScale: 1.0,         // 0.5 .. 2.0 x display resolution (see renderRatios)
  sharpening: 0.5,          // 0 .. 1, contrast-adaptive sharpening after scaling
  dynamicRes: false,        // lower renderScale automatically to hold the frame-rate target
  shadows: true,
  shadowRes: 2048,          // 1024 | 2048 | 4096
  bloom: true,
  antialias: 'smaa',        // 'none' | 'fxaa' | 'smaa'
  vegetation: 0.85,         // 0.2 .. 1.0 density
  viewDistance: 2200,       // 600 .. 3200
  water: 'high',            // 'low' | 'high'
  grass: true,
  clouds: 'high',           // 'off' | 'low' | 'high' | 'ultra' (volumetric)
  ao: true,                 // screen-space ambient occlusion
  filmGrain: true,
  vignette: true,
  // display
  fov: 75,                  // 60 .. 100
  brightness: 1.0,          // 0.6 .. 1.6 (exposure multiplier)
  showFps: false,
  maxFps: 0,                // 0 = match the display; otherwise a frame-rate cap
  // audio (0..1)
  masterVolume: 0.8,
  musicVolume: 0.55,
  sfxVolume: 0.9,
  ambienceVolume: 0.8,
  voiceVolume: 1.0,
  narrator: 'full',         // 'full' | 'story' | 'off': how often the pilot speaks while you play
  subtitles: true,
  // controls
  mouseSensitivity: 1.0,    // 0.2 .. 3.0
  invertY: false,
  toggleCrouch: false,
  gamepadSensitivity: 1.0,  // 0.3 .. 2.5, right-stick turn rate
  gamepadRumble: true,
  // gameplay
  difficulty: 'castaway',
  headBob: true,
  hudOpacity: 1.0,          // 0.3 .. 1.0
  crosshair: true,
};

export const CONTROLS = [
  ['W A S D', 'Move'], ['Mouse', 'Look'], ['Shift', 'Sprint'], ['Space', 'Jump / swim up'],
  ['C', 'Crouch'], ['E', 'Interact / pick up'], ['Left click', 'Attack / fire / gather'],
  ['Right click', 'Aim'], ['R', 'Reload'], ['1 - 6', 'Hotbar'], ['Tab', 'Inventory & crafting'],
  ['M', 'Map'], ['F', 'Use held item (eat, drink, bandage)'], ['Q', 'Holster'], ['Esc', 'Pause'],
  ['G', 'Animal: manage · Building: pick up'], ['J', 'Animals: follow me'], ['U', 'Animals: stay here'], ['K', 'Level and blueprints'],
  ['R', 'Building: turn the piece · Bow: change arrows'], ['V', 'Riding: change the view'],
  ['Hold left click', 'Fishing rod: cast · strike · reel'], ['R', 'Fishing rod: reel in'],
];

// Gamepad layout (standard mapping). Labels use Xbox names; [glyph, action].
export const GAMEPAD_CONTROLS = [
  ['LS', 'Move · click to sprint'], ['RS', 'Look'], ['A', 'Jump / swim up'], ['B', 'Crouch / dive'],
  ['X', 'Interact · reload'], ['Y', 'Inventory & crafting'], ['RT', 'Attack / fire / gather'], ['LT', 'Aim'],
  ['LB RB', 'Previous / next item'], ['UP', 'Use held item'], ['DOWN', 'Holster'], ['LEFT', 'Map'],
  ['RT', 'Fishing rod: hold to cast · strike · reel'], ['X', 'Fishing rod: reel in'],
  ['RIGHT', 'Animals: manage · follow · stay'], ['LB', 'Riding: change the view'], ['X', 'Riding: get down'],
  ['MENU', 'Pause'], ['FLY', 'Flying: left stick steer · RT/LT throttle · LB/RB rudder'],
];

export const LOADING_TIPS = [
  'Crouch in tall grass and smugglers lose sight of you faster.',
  'Coconuts give both food and water. Knock them from palms with a hatchet.',
  'Seawater makes thirst worse. Find the falls in the west for fresh water.',
  'A lit campfire becomes your respawn point.',
  'Gunshots carry across the island. Every smuggler within earshot will come looking.',
  'Cook meat at a campfire. Raw meat makes you sick.',
  'The caldera is hot. Do not stand in the vents.',
  'Each part you install on the plane is saved, even if you die.',
  'The bow is silent. The rifle is not.',
  'Swimming drains stamina. Rest on the reef if you need to.',
  'Strike when the float goes under, not while it bobs. Reel between a fish\u2019s runs, never during them.',
  'Fish bite best at dawn and dusk, and faster on cut bait.',
  'Set fish traps in knee-deep water and come back later. They keep fishing while you work.',
  'A spear takes fish in the shallows. Move slowly: a running shadow sends the school flying.',
  'Giant trevally hunt the reef pass. Bring bait and patience.',
  'Knock an animal out with a club or sedative arrows, then feed it until it trusts you.',
  'A sleeping animal wakes if its torpor runs out. Keep sedating it while it eats.',
  'Spend level points and learn blueprints in the level panel. A saddle needs a blueprint too.',
  'Smugglers fear a tyrannosaur as much as you do. Lead one to their camp and stand well back.',
  'Lay a foundation first, then walls, a roof and a door. Sleep in a bed to skip the night.',
  'Stone walls stop teeth that timber does not.',
  'Rust-red boulders in the highlands hold iron ore. Smelt it in a forge.',
];

// Follows the voice set in use (tools/voice/use.mjs). ElevenLabs' free plan asks for this credit wherever its voices are heard.
export const VOICE_CREDIT = VOICE_SET === 'elevenlabs'
  ? { short: 'Voices: elevenlabs.io', long: 'AI voices by elevenlabs.io' }
  : { short: '', long: 'Kokoro-82M, an open speech model' };

export const CREDITS = [
  ['A game made with', 'Three.js · Blender · Web Audio'],
  ['Design, code & world', 'Claude Code'],
  ['3D assets', 'Modeled in Blender 5.3'],
  ['Scanned rocks, props & weapons', 'Poly Haven (CC0)'],
  ['Characters & animation', 'MakeHuman community · Quaternius · three.js examples'],
  ['Sound & music', 'Synthesized in real time with Web Audio'],
  ['Voices', VOICE_CREDIT.long],
  ['Special thanks', 'Everyone who ever crash-landed and kept going'],
];
