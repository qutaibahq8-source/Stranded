// Inventory (36 slots, first 6 = hotbar) and crafting.
import { ITEMS, RECIPES, INVENTORY_SLOTS } from './data.js';

export class Inventory {
  // The player's own bag by default; animals and storage chests use the same class with another size and event.
  constructor(bus, size = INVENTORY_SLOTS, event = 'inv:changed') {
    this.bus = bus; this.size = size; this.event = event;
    this.slots = new Array(size).fill(null);
  }

  changed() { this.bus.emit(this.event, this); }
  get weight() { let w = 0; for (const s of this.slots) if (s) w += s.count * (ITEMS[s.id]?.weight ?? 0.5); return w; }

  count(id) { let n = 0; for (const s of this.slots) if (s && s.id === id) n += s.count; return n; }
  has(cost) { for (const [id, n] of Object.entries(cost)) if (this.count(id) < n) return false; return true; }
  freeSlots() { return this.slots.filter((s) => !s).length; }

  makeStack(id, count) {
    const def = ITEMS[id];
    const st = { id, count };
    if (def?.durability) st.dur = def.durability;
    if (def?.uses) st.uses = 0; // flasks start empty
    if (def?.mag) st.mag = 0;
    return st;
  }

  // Returns how many could NOT be added.
  add(id, count = 1, extra = null) {
    const def = ITEMS[id];
    if (!def) return count;
    let left = count;
    // top up existing stacks first
    if (def.stack > 1) for (const s of this.slots) {
      if (!left) break;
      if (s && s.id === id && s.count < def.stack) { const k = Math.min(def.stack - s.count, left); s.count += k; left -= k; }
    }
    // prefer hotbar slots for tools/weapons, back slots for resources
    const prefersHotbar = !!(def.equip || def.consumable || def.placeable);
    const order = prefersHotbar || this.event !== 'inv:changed' ? [...this.slots.keys()] : [...this.slots.keys()].slice(6).concat([0, 1, 2, 3, 4, 5]);
    for (const i of order) {
      if (!left) break;
      if (!this.slots[i]) { const k = Math.min(def.stack, left); this.slots[i] = this.makeStack(id, k); if (extra) Object.assign(this.slots[i], extra); left -= k; }
    }
    if (left !== count) this.changed();
    return left;
  }

  remove(id, count = 1) {
    if (this.count(id) < count) return false;
    let left = count;
    for (let i = this.slots.length - 1; i >= 0 && left; i--) {
      const s = this.slots[i];
      if (s && s.id === id) { const k = Math.min(s.count, left); s.count -= k; left -= k; if (s.count <= 0) this.slots[i] = null; }
    }
    this.changed();
    return true;
  }

  consume(cost) { if (!this.has(cost)) return false; for (const [id, n] of Object.entries(cost)) this.remove(id, n); return true; }

  removeAt(slot, count = 1) {
    const s = this.slots[slot];
    if (!s) return null;
    const k = Math.min(count, s.count);
    s.count -= k;
    const taken = { ...s, count: k };
    if (s.count <= 0) this.slots[slot] = null;
    this.changed();
    return taken;
  }

  // moves a stack (or half of it) into another bag, wear and loaded rounds included; returns how many went over
  give(slot, other, half = false) {
    const s = this.slots[slot]; if (!s) return 0;
    const n = half ? Math.ceil(s.count / 2) : s.count; let left = n;
    if ((ITEMS[s.id]?.stack || 1) > 1) left = other.add(s.id, n);
    else { const free = other.slots.indexOf(null); if (free >= 0) { other.slots[free] = { ...s, count: 1 }; left = 0; other.changed(); } }
    const went = n - left; if (went) { s.count -= went; if (s.count <= 0) this.slots[slot] = null; this.changed(); }
    return went;
  }

  move(from, to) {
    if (from === to || from < 0 || to < 0) return;
    const a = this.slots[from], b = this.slots[to];
    if (a && b && a.id === b.id && ITEMS[a.id].stack > 1) {
      const k = Math.min(ITEMS[a.id].stack - b.count, a.count);
      b.count += k; a.count -= k; if (a.count <= 0) this.slots[from] = null;
    } else { this.slots[from] = b; this.slots[to] = a; }
    this.changed();
  }

  durabilityRatio(s) {
    const def = ITEMS[s.id];
    if (def.durability && s.dur != null) return Math.max(0, s.dur / def.durability);
    if (def.uses) return (s.uses || 0) / def.uses;
    return null;
  }

  // UI model. ctx: { near(station), knows(recipe id), carry }
  model(ctx, equippedSlot) {
    const many = (cost) => Math.min(...Object.entries(cost).map(([id, n]) => Math.floor(this.count(id) / n)));
    return {
      slots: this.slots.map((s) => (s ? { id: s.id, count: s.count, durability: this.durabilityRatio(s) } : null)),
      recipes: RECIPES.map((r) => {
        const stationOk = !r.station || ctx.near(r.station), n = many(r.cost);
        return { id: r.id, outId: r.out.id, outCount: r.out.count, cost: r.cost, canCraft: n > 0 && stationOk, many: n, known: ctx.knows(r.id), group: r.group, station: r.station, stationOk };
      }),
      equippedSlot, kg: this.weight, carry: ctx.carry,
    };
  }

  serialize() { return this.slots.map((s) => (s ? { ...s } : null)); }
  load(arr) { this.slots = new Array(this.size).fill(null); (arr || []).forEach((s, i) => { if (s && ITEMS[s.id] && i < this.size) this.slots[i] = { ...s }; }); this.changed(); }
}
