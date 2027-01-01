// Levels: experience for everything the castaway does, points for the body, points for blueprints, and how much can be
// carried. Player keeps the numbers that follow from it in P.max, P.power, P.quick and P.load.
import { RECIPES, BLUEPRINTS, PLAYER_STATS, MAX_LEVEL, BASE_CARRY, xpForLevel, blueprintPoints, ITEMS } from './data.js';

const XP = { discover: 45, note: 16, searched: 40, installed: 130, refueled: 60, fish: 9, smuggler: 42, boss: 320, boar: 12, crab: 4, build: 3, knockout: .6, place: 30 };

export class Progress {
  constructor(G) {
    this.G = G; this.reset(); const B = G.bus, on = (e, f) => B.on(e, (x) => { if (G.state === 'playing' || G.state === 'flight') f(x || {}); });
    on('harvest', ({ count = 1, id }) => this.gain(count * (id === 'ore' ? 1.6 : id === 'berries' || id === 'fiber' ? .5 : .9)));
    on('crafted', ({ recipe }) => this.gain(1.5 + Object.values(recipe.cost).reduce((a, b) => a + b, 0) * .22));
    on('ai:killed', ({ agent }) => { if (!agent.byBeast) this.gain(agent.role === 'boss' ? XP.boss : XP.smuggler, 'kill'); });
    on('animal:killed', ({ agent }) => { if (!agent.byBeast) this.gain(XP[agent.kind] || 5, 'kill'); });
    on('dino:killed', ({ dino, by, xp }) => { if (by === G.player) this.gain(xp, 'kill'); else if (by?.tamed) this.gain(xp * .5, 'kill'); });
    on('dino:knockedOut', ({ dino, by }) => { if (by === G.player) this.gain(dino.sp.xp * XP.knockout); });
    on('dino:tamed', ({ xp }) => this.gain(xp, 'tame'));
    on('fish:caught', ({ weight = 1, newSpecies }) => this.gain(XP.fish + weight * 2 + (newSpecies ? 14 : 0)));
    on('poi:discovered', () => this.gain(XP.discover)); on('note:read', () => this.gain(XP.note));
    on('plane:searched', () => this.gain(XP.searched)); on('plane:installed', () => this.gain(XP.installed)); on('plane:refueled', () => this.gain(XP.refueled));
    on('built', () => this.gain(XP.build)); on('campfire:built', () => this.gain(4));
  }
  reset() { this.level = 1; this.xp = 0; this.points = 0; this.bp = 0; this.stats = Object.fromEntries(Object.keys(PLAYER_STATS).map((k) => [k, 0])); this.known = new Set(); this.total = 0; this.live = 0; if (this.G.player) this.apply(); }

  get need() { return xpForLevel(this.level); }
  gain(n, why = null) {
    if (this.level >= MAX_LEVEL || !(n > 0)) return; this.xp += n; this.total += n; this.recent = (this.recentT > 0 ? this.recent : 0) + n; this.recentT = 2.2;
    while (this.xp >= this.need && this.level < MAX_LEVEL) { this.xp -= this.need; this.levelUp(); } void why;
  }
  levelUp() {
    const G = this.G; this.level++; this.points++; const b = blueprintPoints(this.level); this.bp += b; G.player.health = Math.min(G.player.max.health, G.player.health + 15);
    const fresh = Object.keys(BLUEPRINTS).filter((k) => BLUEPRINTS[k][0] === this.level).length;
    G.audio.play('level_up', { volume: .8 }); G.ui.notify(`Level ${this.level}`, 'discovery'); G.ui.notify(`+1 body point, +${b} blueprint points${fresh ? ` · ${fresh} new blueprint${fresh > 1 ? 's' : ''}` : ''} (K)`, 'info', 'star'); G.stats.level = this.level; G.bus.emit('level:up', { level: this.level });
  }
  spend(stat) {
    if (this.points <= 0 || !PLAYER_STATS[stat]) return false; this.points--; this.stats[stat]++; const P = this.G.player, before = { ...P.max }; this.apply(); for (const k of ['health', 'food', 'water', 'stamina', 'oxygen']) P[k] += P.max[k] - before[k]; return true;
  }
  // blueprints
  knows(id) { return !BLUEPRINTS[id] || this.known.has(id); }
  canLearn(id) { const b = BLUEPRINTS[id]; return !!b && !this.known.has(id) && this.level >= b[0] && this.bp >= b[1]; }
  learn(id) { if (!this.canLearn(id)) return false; this.bp -= BLUEPRINTS[id][1]; this.known.add(id); const r = RECIPES.find((x) => x.id === id); this.G.ui.notify(`Learned: ${ITEMS[r.out.id].name}`, 'item', r.out.id); this.G.bus.emit('blueprint:learned', { id, count: this.known.size }); return true; }

  apply() {
    const P = this.G.player, s = this.stats, per = (k) => PLAYER_STATS[k].per * s[k];
    P.max = { health: 100 + per('health'), stamina: 100 + per('stamina'), oxygen: 100 + per('oxygen'), food: 100 + per('food'), water: 100 + per('water') };
    P.carry = BASE_CARRY + per('weight'); P.power = 1 + per('melee') / 100; P.quick = 1 + per('speed') / 100;
  }
  update(dt) {
    const G = this.G, P = G.player; this.recentT = Math.max(0, (this.recentT || 0) - dt); this.live += dt; if (this.live > 15) { this.live -= 15; this.gain(1); }
    P.load = G.inventory.weight / P.carry; if (P.load > 1 && !(this.warnT > 0)) { this.warnT = 45; G.ui.notify('You are carrying too much. Drop something, or give it to a tamed animal or a chest.', 'warn', 'weight'); } this.warnT = Math.max(0, (this.warnT || 0) - dt); if (P.load < .9) this.warnT = 0;
  }
  hud() { return { level: this.level, k: this.level >= MAX_LEVEL ? 1 : this.xp / this.need, recent: this.recentT > 0 ? this.recent : 0, points: this.points, bp: this.bp, load: this.G.player.load || 0, kg: this.G.inventory.weight, max: this.G.player.carry }; }

  // everything the panel shows
  model() {
    const inv = this.G.inventory;
    return { level: this.level, xp: Math.floor(this.xp), need: this.need, points: this.points, bp: this.bp, stats: Object.entries(PLAYER_STATS).map(([id, d]) => ({ id, ...d, n: this.stats[id], value: id === 'melee' || id === 'speed' ? 100 + d.per * this.stats[id] : id === 'weight' ? BASE_CARRY + d.per * this.stats[id] : 100 + d.per * this.stats[id] })),
      prints: RECIPES.filter((r) => BLUEPRINTS[r.id]).map((r) => ({ id: r.id, out: r.out, cost: r.cost, station: r.station, group: r.group, level: BLUEPRINTS[r.id][0], price: BLUEPRINTS[r.id][1], known: this.known.has(r.id), can: this.canLearn(r.id) })).sort((a, b) => a.level - b.level || a.price - b.price), kg: inv.weight, carry: this.G.player.carry };
  }
  serialize() { return { v: 1, level: this.level, xp: Math.round(this.xp * 10) / 10, points: this.points, bp: this.bp, stats: this.stats, known: [...this.known], total: Math.round(this.total) }; }
  load(s, old = null) {
    this.reset();
    if (s?.v === 1) { Object.assign(this, { level: s.level, xp: s.xp, points: s.points, bp: s.bp, total: s.total || 0 }); Object.assign(this.stats, s.stats); this.known = new Set((s.known || []).filter((k) => BLUEPRINTS[k])); this.apply(); return; }
    // a game saved before there were levels: credit what has been done, without the fanfare
    if (old) { let n = (old.stats?.smugglersKilled || 0) * XP.smuggler + (old.discovered?.length || 0) * XP.discover + (old.plane?.installed?.length || 0) * XP.installed + (old.stats?.fishCaught || 0) * XP.fish + (old.time || 0) / 15 + (old.stats?.crafted || 0) * 4; this.total = n; while (n >= this.need && this.level < 20) { n -= this.need; this.level++; this.points++; this.bp += blueprintPoints(this.level); } this.xp = Math.min(n, this.need - 1); this.apply(); }
  }
}
