// The spoken story: the pilot's narration, the radio, the smugglers' shouts and the notes read aloud.
// Lines live in voice/script.json; the recordings are one pack, assets/voice/lines.json ({ id: base64 mp3 }),
// made by tools/voice/make_voice.py. Subtitles always show, so the game reads the same with no sound at all.
import SCRIPT from './voice/script.json';
import SECONDS from './voice/durations.json';
import { fetchBytes } from './assets.js';

const LINES = Object.fromEntries(SCRIPT.lines.map((l) => [l.id, l]));
const NOTE_ID = Object.fromEntries(SCRIPT.lines.filter((l) => l.note).map((l) => [l.note, l.id]));

// how strongly a line insists: a line two steps above the one playing cuts it off, anything else waits its turn
const MUSE = 1, NOTE = 3, NEED = 3, PLACE = 3, STORY = 4, URGENT = 5, CUT = 9;
const GAP = 0.55;                      // breath between two lines
const MUSINGS = ['mu_friday', 'mu_chart', 'mu_father', 'mu_self', 'mu_clinic', 'mu_desk'];

export class VoiceOver {
  constructor(G) {
    this.G = G;
    this.pack = null;                  // id -> base64, once loaded
    this.buffers = new Map();          // decoded lines, most recent last
    this.queue = [];
    this.cur = null;                   // { id, prio, t, dur, src, gain, buf, at }
    this.said = new Set();             // once-only lines already spoken (saved with the game)
    this.last = {};                    // game time each repeatable line group was last used
    this.later = [];                   // lines waiting on a delay
    this.gap = 0; this.quiet = 0; this.museAt = 200;
    this.barkT = 0;
    this.listen();
  }

  // ------------------------------------------------------------- loading
  load() {
    this.loading ||= fetchBytes('voice/lines.json')
      .then((b) => { this.pack = JSON.parse(new TextDecoder().decode(b)); })
      .catch((e) => console.warn('[voice] recordings not available, subtitles only:', e.message));
    return this.loading;
  }
  // wait for the recordings, but never hold the game up for long
  ready(maxSeconds = 6) { return Promise.race([this.load(), new Promise((r) => setTimeout(r, maxSeconds * 1000))]); }

  async decode(id) {
    const ctx = this.G.audio.ctx;
    if (!ctx || !this.pack?.[id]) return null;
    let b = this.buffers.get(id);
    if (b === undefined) {
      const bin = atob(this.pack[id]), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      b = ctx.decodeAudioData(u.buffer).catch((e) => { console.warn('[voice]', id, e.message); return null; });
    }
    this.buffers.delete(id); this.buffers.set(id, b);
    while (this.buffers.size > 28) this.buffers.delete(this.buffers.keys().next().value);
    return b;
  }
  prepare(ids) { for (const id of ids) this.decode(id); }

  seconds(id) { const l = LINES[id]; return SECONDS[id] ?? Math.max(1.5, (l?.text || '').length / 14); }

  // ------------------------------------------------------------- playing
  // Speak now. Resolves nothing; returns the line's length so a shot can be cut to it.
  start(id, o = {}) {
    const l = LINES[id];
    if (!l) { console.warn('[voice] no line', id); return 0; }
    this.stop(0.08);
    const dur = this.seconds(id);
    const cur = this.cur = { id, prio: o.prio ?? STORY, t: 0, dur, offset: 0, position: o.position || null };
    const text = o.text ?? l.text, who = o.who !== undefined ? o.who : l.who;
    if (text && o.subtitle !== false) { cur.caption = [who, text, o.linger ?? 0.7]; this.G.ui.subtitle(who, text, dur + cur.caption[2]); }
    this.sound(cur);
    return dur;
  }
  // put the recording on the air, from `cur.offset` seconds in
  async sound(cur) {
    const A = this.G.audio;
    const buf = await this.decode(cur.id);
    if (!buf || this.cur !== cur || cur.held) return;
    // the clock kept running while the line was decoding: stay in step with the subtitle and the shot
    cur.src = A.playBuffer(buf, { position: cur.position, offset: cur.t > 0.25 ? cur.t : cur.offset });
    if (cur.src && !cur.position) A.duck(0.5, Math.max(0.2, cur.dur - cur.t));
  }
  stop(fade = 0.12) {
    this.cur?.src?.stop(fade);
    this.cur = null;
  }
  silence() { this.stop(); this.queue = []; this.later = []; }
  // pause and resume keep the place in the line
  hold() { const c = this.cur; if (c && !c.held) { c.held = true; c.src?.stop(0.05); c.src = null; } }
  release() { const c = this.cur; if (c?.held) { c.held = false; c.offset = Math.max(0, c.t - 0.3); if (c.caption) this.G.ui.subtitle(c.caption[0], c.caption[1], c.dur - c.t + c.caption[2]); this.sound(c); } }

  // For the cutscenes: speak immediately, over anything else.
  line(id, o = {}) { return this.start(id, { prio: CUT, ...o }); }

  // For play: speak when there is room. `once` lines are never repeated in a playthrough.
  say(id, o = {}) {
    const prio = o.prio ?? STORY, mode = this.G.settings.narrator || 'full';
    if (mode === 'off' && !o.asked) return false;
    if (mode === 'story' && prio < STORY && !o.asked) return false;
    if (o.once !== false && !o.asked) { if (this.said.has(id)) return false; this.said.add(id); }
    if (o.delay) { this.later.push({ id, o: { ...o, once: false, delay: 0 }, at: o.delay }); return true; }
    if (!this.cur && this.gap <= 0) { this.start(id, { ...o, prio }); return true; }
    if (o.asked || (this.cur && prio >= this.cur.prio + 2)) {   // interrupts
      this.start(id, { ...o, prio }); return true;
    }
    if (prio <= MUSE) return false;
    this.queue.push({ id, o: { ...o, prio }, ttl: o.ttl ?? 16 });
    this.queue.sort((a, b) => b.o.prio - a.o.prio);
    if (this.queue.length > 5) this.queue.length = 5;
    return true;
  }
  // a repeatable line from a small group, at most once every `every` seconds
  now(group, ids, every, o = {}) {
    if (this.G.time - (this.last[group] ?? -1e9) < every) return;
    this.last[group] = this.G.time;
    const n = this.last[group + '#'] = ((this.last[group + '#'] ?? -1) + 1) % ids.length;
    this.say(ids[n], { ...o, once: false });
  }

  // a note picked up in the world, read in its writer's voice
  note(title, speaker, text) {
    const id = NOTE_ID[title];
    const sec = Math.max(6, text.length / 14);
    if (id) this.start(id, { prio: NOTE, text, who: speaker, linger: 1.2 });
    else this.G.ui.subtitle(speaker, text, sec);
  }

  // smugglers shout from where they stand
  bark(agent, id, subtitle = true) {
    const l = LINES[id];
    if (!l || !agent) return;
    this.barkT = this.G.time;
    const pos = { x: agent.pos.x, y: agent.pos.y + 1.6, z: agent.pos.z };
    this.decode(id).then((buf) => { if (buf && this.G.state === 'playing') this.G.audio.playBuffer(buf, { position: pos, distance: 26 }); });
    if (subtitle && !this.cur && agent.pos.distanceTo(this.G.player.pos) < 60) this.G.ui.subtitle(l.who || 'Smuggler', l.text, this.seconds(id) + 0.6);
  }

  // ------------------------------------------------------------- the story, triggered by play
  listen() {
    const { bus } = this.G, G = this.G;
    const playing = (fn) => (e) => { if (G.state === 'playing') fn(e || {}); };
    bus.on('pickup', playing(({ id }) => {
      if (id === 'fuel_can') this.say('fuel', { delay: 0.5 });
      else if (LINES[id] && id.startsWith('part_')) this.say(id, { delay: 0.5 });
      const parts = G.stats.partsFound || 0;
      if (this.said.has('radioget') && G.ai.boss?.alive) {
        if (parts >= 6) this.say('rk_last', { delay: 9 });
        else if (parts >= 3) this.say('rk_alive', { delay: 9 });
      }
    }));
    bus.on('plane:searched', () => { this.say('log', { asked: true, prio: STORY, linger: 1 }); this.say('stripped', { ttl: 60 }); this.say('plan', { ttl: 60 }); });
    bus.on('plane:installed', () => {
      const n = G.plane.installed.size;
      if (G.plane.ready()) this.say('ready', { delay: 0.6 });
      else if (G.plane.allInstalled()) this.say('inst_all', { delay: 0.6 });
      else if (n === 1) this.say('inst_first', { delay: 0.6 });
      else if (n === 4) this.say('inst_half', { delay: 0.6 });
    });
    bus.on('plane:refueled', () => { if (G.plane.ready()) this.say('ready', { delay: 0.6 }); });
    bus.on('plane:board', () => { this.silence(); this.say('board', { once: false, delay: 0.8 }); });
    bus.on('plane:crashed', () => { this.silence(); this.say('again', { once: false, delay: 3 }); });
    bus.on('poi:discovered', playing(({ id }) => { if (LINES['poi_' + id]) this.say('poi_' + id, { prio: PLACE, delay: 1.4, ttl: 25 }); }));
    bus.on('campfire:built', playing(() => this.say('fire', { prio: PLACE, delay: 1 })));
    bus.on('fish:caught', playing(({ weight }) => { if (weight >= 8) this.say('bigfish', { delay: 0.6 }); else this.say('fish', { prio: PLACE, delay: 0.8 }); }));
    bus.on('weapon:equipped', playing(({ id }) => { if (id === 'hatchet') this.say('hatchet', { prio: PLACE, delay: 0.4 }); }));
    bus.on('ai:alert', playing(({ agent }) => {
      if (agent.role === 'boss') { if (!this.said.has('rk_boss')) { this.said.add('rk_boss'); this.bark(agent, 'rk_boss'); } }
      else if (G.time - this.barkT > 5) this.bark(agent, this.barkId(agent));
      if (G.time - (this.last.spotted ?? -1e9) > 150) { this.last.spotted = G.time; this.say('spotted', { prio: URGENT, once: false, delay: 1.5, ttl: 3 }); }
    }));
    bus.on('ai:killed', playing(({ agent }) => {
      if (agent.byBeast) return;
      if (agent.role === 'boss') { this.say('boss', { delay: 2.2, ttl: 30 }); return; }
      // a comrade close enough to see it calls out
      const o = G.ai.agents.find((a) => a !== agent && a.kind === 'smuggler' && a.alive && a.pos.distanceTo(agent.pos) < 45);
      if (o && G.time - this.barkT > 3) { this.barkT = G.time; this.later.push({ bark: o, id: this.voiceOf(o) + '_3', at: 0.8 }); }
      const n = G.stats.smugglersKilled || 0;
      if (!this.said.has('kill')) this.say('kill', { delay: 3, ttl: 40 });
      else if (n >= 2 && !this.said.has('radioget')) {
        this.say('radioget', { delay: 2.5, ttl: 40 });
        if (G.ai.boss?.alive) this.say('rk_teo', { delay: 7, ttl: 40 });
      }
    }));
    bus.on('player:hurt', playing(({ cause }) => { if (G.player.health < 38 && G.player.health > 0 && cause !== 'thirst' && cause !== 'hunger') this.now('hurt', ['hurt1', 'hurt2'], 100, { prio: URGENT, ttl: 3 }); }));
    bus.on('player:died', () => this.silence());
  }
  voiceOf(agent) { return Math.floor(agent.home ? Math.abs(agent.home.x * 7 + agent.home.z * 13) : 0) % 2 ? 'gA' : 'gB'; }
  barkId(agent) { const v = this.voiceOf(agent); const n = this.last.barkN = ((this.last.barkN || 0) + 1) % 2; return `${v}_${n + 1}`; }

  onStart(fresh) {   // control handed to the player
    this.quiet = 0; this.gap = 0;
    if (fresh) this.say('start', { delay: 2.2 });
  }
  onRespawn() { this.now('respawn', ['respawn1', 'respawn2'], 0, { delay: 1.6 }); }

  // ------------------------------------------------------------- per frame (not while paused)
  update(dt) {
    const G = this.G, c = this.cur;
    if (c) {
      if (!c.held) c.t += dt;
      if (c.t >= c.dur) { this.cur = null; this.gap = GAP; }
    } else this.gap = Math.max(0, this.gap - dt);
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i];
      if ((l.at -= dt) > 0) continue;
      this.later.splice(i, 1);
      if (l.bark) { if (l.bark.alive) this.bark(l.bark, l.id); } else this.say(l.id, l.o);
    }
    for (let i = this.queue.length - 1; i >= 0; i--) if ((this.queue[i].ttl -= dt) <= 0) this.queue.splice(i, 1);
    if (!this.cur && this.gap <= 0 && this.queue.length) { const q = this.queue.shift(); this.start(q.id, q.o); }

    if (G.state === 'flight') { if (G.plane.airborne && G.plane.pos.y > 14) this.say('airborne', { once: true }); return; }
    if (G.state !== 'playing') return;
    const P = G.player, W = G.weather.state;
    if (!this.said.has('wreck') && P.pos.distanceTo(G.plane.pos) < 34) this.say('wreck');
    const calm = !G.ai.anyAlert();
    if (P.water < 22) this.now('thirst', ['thirst1', 'thirst2'], 240, { prio: NEED });
    if (P.food < 20) this.now('hunger', ['hunger1', 'hunger2'], 260, { prio: NEED });
    if (calm) {
      if (G.hour > 17.7 && G.hour < 18.6) this.say('dusk', { prio: PLACE });
      if (G.day >= 2 && G.hour > 5.8 && G.hour < 9) this.say('day2', { prio: STORY });
      if (W.rain > 0.4 && !P.underwater) this.say('rain', { prio: PLACE });
    }
    // now and then, when nothing else is going on, a thought
    this.quiet = this.cur || !calm || P.underwater || G.ui.isOverlayOpen() ? 0 : this.quiet + dt;
    this.museAt -= dt;
    if (this.museAt <= 0 && this.quiet > 25) {
      const id = MUSINGS.find((m) => !this.said.has(m));
      if (id) this.say(id, { prio: MUSE });
      this.museAt = 260 + Math.random() * 160;
    }
  }

  reset(said = []) { this.silence(); this.said = new Set(said); this.last = {}; this.museAt = 200; }
  serialize() { return [...this.said]; }
  // which once-only lines an older save, made before the game had voices, is already past
  static guess(s) {
    const out = ['start', 'fire', 'fish', 'hatchet', 'rain', 'dusk'], pl = s.plane || {}, n = (pl.installed || []).length;
    if (pl.searched) out.push('wreck', 'stripped', 'plan');
    if (n >= 1) out.push('inst_first');
    if (n >= 4) out.push('inst_half');
    if (s.stats?.smugglersKilled) out.push('kill');
    if ((s.day || 1) > 1) out.push('day2');
    return out;
  }
}
export { LINES as VOICE_LINES };
