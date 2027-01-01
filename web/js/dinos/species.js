// The prehistoric animals of Ashfall Island: size, strength, temper, where they live, what they eat and what they give.
// Values are for level 1; health, damage and torpor grow with the level (see Dino.setLevel).
//   temper  hunter    attacks what it can catch          defensive  leaves you alone until it or its herd is hurt
//           skittish  runs when something comes close    docile     does not care
//   body    circles the animal occupies: [joint or z offset, radius]      hits  spheres that can be hit: [joint, radius, part]
//   ride    saddle item, seat height above the chest joint and z offset, camera distance
//   tame    how filling each food is; `need` is the total at level 1; `every` seconds between meals
export const SPECIES = {
  dodo: {
    name: 'Dodo', latin: 'Raphus cucullatus', temper: 'docile', diet: 'plants', hp: 42, dmg: 4, torpor: 32, walk: .7, run: 3.2, turn: 3.2, accel: 5,
    sight: 12, reach: .9, cool: 1.3, attacks: ['bite'], xp: 4, tall: 1.0, slots: 6, stamina: 100, wade: .25, view: 130,
    body: [[0, .32]], hits: [['hips', .32, 'body'], ['neck1', .2, 'body'], ['head', .17, 'head']],
    loot: { raw_meat: 2, feather: 5, hide: 1 }, tame: { need: 30, every: 5, foods: { berries: 4, coconut: 8 } },
    herd: [2, 4], groups: 6, roam: 22, step: 0, calls: ['dodo_coo'], callEvery: 11, lod: 30,
    habitat: (e) => e.h > 1.2 && e.h < 16 && e.slope < .16 && !e.lava, levels: [1, 14],
  },
  raptor: {
    name: 'Utahraptor', latin: 'Utahraptor ostrommaysi', temper: 'hunter', diet: 'meat', hp: 165, dmg: 9.5, torpor: 170, walk: 1.7, run: 9.4, turn: 3.4, accel: 6,
    sight: 46, reach: 2.3, cool: 1.15, attacks: ['bite', 'bite', 'slash'], xp: 16, tall: 2.1, slots: 12, stamina: 160, wade: .7, view: 260,
    body: [[-.25, .42], [.55, .36]], hits: [['hips', .42, 'body'], ['chest', .40, 'body'], ['neck1', .28, 'body'], ['head', .27, 'head'], ['tail1', .26, 'body'], ['tail3', .16, 'body'], ['shin_l', .17, 'body'], ['shin_r', .17, 'body']],
    loot: { raw_meat: 4, hide: 3, feather: 4, bone: 2 }, tame: { need: 70, every: 7, foods: { raw_meat: 7, cooked_meat: 3, raw_fish: 4, prime_meat: 24 } },
    ride: { saddle: 'saddle_raptor', seat: [.34, .22], cam: [4.6, 1.5], jump: 7.4, run: 11.5 },
    herd: [2, 3], groups: 4, roam: 46, step: 0, calls: ['raptor_call', 'raptor_chirp'], callEvery: 16, lod: 42,
    habitat: (e) => e.h > 12 && e.h < 120 && e.slope < .24 && !e.lava && e.start > 190 && e.camp > 1.25, levels: [2, 24],
  },
  ptera: {
    name: 'Pteranodon', latin: 'Pteranodon longiceps', temper: 'skittish', diet: 'meat', hp: 125, dmg: 9, torpor: 110, walk: 1.1, run: 3.2, turn: 2.6, accel: 5, flies: true, air: 13,
    sight: 24, reach: 1.9, cool: 1.1, attacks: ['bite'], xp: 14, tall: 1.9, slots: 10, stamina: 180, wade: .2, view: 420,
    body: [[0, .45]], hits: [['hips', .34, 'body'], ['chest', .36, 'body'], ['neck2', .2, 'body'], ['head', .24, 'head'], ['fore_l', .34, 'body'], ['fore_r', .34, 'body'], ['wing_l', .34, 'body'], ['wing_r', .34, 'body']],
    loot: { raw_meat: 3, hide: 2, bone: 1 }, tame: { need: 60, every: 7, foods: { raw_fish: 8, raw_meat: 6, cooked_fish: 4, cooked_meat: 3, prime_meat: 20 } },
    ride: { saddle: 'saddle_ptera', seat: [.20, -.05], cam: [6.2, 1.3], run: 3.4, fly: 17, sprint: 25 },
    herd: [2, 3], groups: 4, roam: 34, step: 0, calls: ['ptera_screech'], callEvery: 14, lod: 46,
    habitat: (e) => e.h > 1.6 && e.h < 48 && e.slope < .22 && e.coast < 90 && !e.lava && e.camp > 1.2, levels: [1, 20],
  },
  para: {
    name: 'Parasaurolophus', latin: 'Parasaurolophus walkeri', temper: 'skittish', diet: 'plants', hp: 230, dmg: 10, torpor: 160, walk: 1.5, run: 8.3, turn: 2.2, accel: 4,
    sight: 20, reach: 2.9, cool: 1.5, attacks: ['bite'], xp: 14, tall: 4.1, slots: 20, stamina: 190, wade: 1.25, view: 380,
    body: [[-.75, .62], [.35, .62], [1.45, .5]], hits: [['hips', .68, 'body'], ['chest', .66, 'body'], ['neck1', .42, 'body'], ['neck2', .34, 'body'], ['head', .38, 'head'], ['tail1', .48, 'body'], ['tail3', .26, 'body'], ['shin_l', .25, 'body'], ['shin_r', .25, 'body'], ['fore_l', .2, 'body'], ['fore_r', .2, 'body']],
    loot: { raw_meat: 7, hide: 6, bone: 3, prime_meat: 1 }, tame: { need: 110, every: 6, foods: { berries: 5, coconut: 9 } },
    ride: { saddle: 'saddle_para', seat: [.66, .10], cam: [6.6, 1.9], jump: 5.2, run: 10.2 },
    herd: [2, 4], groups: 4, roam: 40, step: .25, calls: ['para_horn'], callEvery: 24, lod: 60,
    habitat: (e) => e.h > 2 && e.h < 46 && e.slope < .16 && !e.lava && e.camp > 1.1, levels: [1, 22],
  },
  trike: {
    name: 'Triceratops', latin: 'Triceratops horridus', temper: 'defensive', diet: 'plants', hp: 420, dmg: 26, torpor: 280, walk: 1.2, run: 6.4, turn: 1.6, accel: 3,
    sight: 18, reach: 3.2, cool: 1.6, attacks: ['gore'], xp: 24, tall: 3.0, slots: 24, stamina: 170, wade: .95, view: 340,
    body: [[-1.0, .95], [.35, .98], [1.55, .85]], hits: [['hips', .98, 'body'], ['chest', .98, 'body'], ['head', .78, 'plate'], ['tail1', .55, 'body'], ['shin_l', .34, 'body'], ['shin_r', .34, 'body'], ['fore_l', .32, 'body'], ['fore_r', .32, 'body']],
    loot: { raw_meat: 9, hide: 10, bone: 5, prime_meat: 1 }, tame: { need: 170, every: 6, foods: { berries: 5, coconut: 9 } },
    ride: { saddle: 'saddle_trike', seat: [.92, -.25], cam: [7.0, 2.2], run: 7.6 },
    herd: [2, 3], groups: 3, roam: 34, step: .45, calls: ['trike_bellow'], callEvery: 26, lod: 60, gather: { wood: 2, fiber: 2, berries: 2 },
    habitat: (e) => e.h > 4 && e.h < 62 && e.slope < .17 && !e.lava && e.start > 120 && e.camp > 1.2, levels: [2, 26],
  },
  bronto: {
    name: 'Brontosaurus', latin: 'Brontosaurus excelsus', temper: 'defensive', diet: 'plants', hp: 1900, dmg: 42, torpor: 950, walk: 1.35, run: 4.2, turn: .7, accel: 1.4,
    sight: 20, reach: 7.5, cool: 2.8, attacks: ['tail'], xp: 90, tall: 7.9, slots: 48, stamina: 240, wade: 2.7, view: 800, tailHits: true,
    body: [['foot_l', .62], ['foot_r', .62], ['hand_l', .58], ['hand_r', .58]], under: true,
    hits: [['hips', 1.55, 'body'], ['chest', 1.55, 'body'], ['neck1', 1.0, 'body'], ['neck2', .62, 'body'], ['head', .55, 'head'], ['tail1', 1.0, 'body'], ['tail2', .72, 'body'], ['tail3', .5, 'body'], ['shin_l', .55, 'body'], ['shin_r', .55, 'body'], ['fore_l', .5, 'body'], ['fore_r', .5, 'body']],
    loot: { raw_meat: 24, hide: 24, bone: 12, prime_meat: 6 }, tame: { need: 420, every: 5, foods: { berries: 5, coconut: 9 } },
    ride: { saddle: 'saddle_bronto', seat: [1.72, .2], cam: [15, 4.5], run: 5.0 },
    herd: [1, 2], groups: 2, roam: 60, step: 1, calls: ['bronto_moan'], callEvery: 34, lod: 110, gather: { wood: 5, fiber: 6, berries: 6 },
    habitat: (e) => e.h > 3 && e.h < 40 && e.slope < .11 && !e.lava && e.start > 120 && e.camp > 1.3, levels: [4, 30],
  },
  rex: {
    name: 'Tyrannosaurus', latin: 'Tyrannosaurus rex', temper: 'hunter', diet: 'meat', hp: 1050, dmg: 46, torpor: 700, walk: 2.1, run: 7.9, turn: 1.5, accel: 2.6,
    sight: 62, reach: 4.6, cool: 1.9, attacks: ['bite'], xp: 120, tall: 4.7, slots: 30, stamina: 260, wade: 1.9, view: 640,
    body: [[-.5, .95], [1.1, .85]], hits: [['hips', 1.02, 'body'], ['chest', 1.0, 'body'], ['neck1', .74, 'body'], ['head', .78, 'head'], ['tail1', .74, 'body'], ['tail2', .55, 'body'], ['tail3', .38, 'body'], ['shin_l', .40, 'body'], ['shin_r', .40, 'body']],
    loot: { raw_meat: 16, hide: 12, bone: 9, prime_meat: 4, rex_tooth: 1 }, tame: { need: 260, every: 8, foods: { raw_meat: 6, prime_meat: 26, cooked_meat: 3, raw_fish: 3 } },
    ride: { saddle: 'saddle_rex', seat: [1.06, .15], cam: [10.5, 2.8], run: 9.4 },
    herd: [1, 1], groups: 2, roam: 85, step: 1, calls: ['rex_growl', 'rex_roar'], callEvery: 30, lod: 90,
    habitat: (e) => e.h > 26 && e.h < 130 && e.slope < .22 && !e.lava && e.start > 330 && e.camp > 1.6, levels: [6, 30],
  },
};

export const KINDS = Object.keys(SPECIES);
export const TAME_NAMES = ['Kiko', 'Mango', 'Ember', 'Tama', 'Basalt', 'Juno', 'Reef', 'Pōpoki', 'Ziggy', 'Koa', 'Nalu', 'Cinder', 'Bruno', 'Ash', 'Pepper', 'Lani', 'Rusty', 'Moana', 'Tiki', 'Duke', 'Coral', 'Makai', 'Biscuit', 'Storm', 'Hina', 'Rocky', 'Sable', 'Maui', 'Clover', 'Talon'];
