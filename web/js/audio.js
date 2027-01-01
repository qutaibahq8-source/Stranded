// =====================================================================
//  STRANDED — procedural audio engine
//  Every sound, ambience bed and music cue is synthesized in real time
//  with the Web Audio API. No imports. Recorded speech (voice.js) is
//  played through its own voice bus.
//  Public API: see ARCHITECTURE.md "Audio API".
// =====================================================================

const LOOKAHEAD = 0.3;     // seconds of audio scheduled ahead of the clock
const TICK_MS = 25;        // scheduler tick
const MAX_VOICES = 32;     // concurrent one-shots (oldest is stolen)

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const chance = (p) => Math.random() < p;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const airCutoff = (d) => clamp(20000 / (1 + d / 45), 500, 20000); // air absorption

// Vowel formants: [freq, Q, gain]
const VOWELS = {
  a:  [[800, 9, 1], [1150, 11, 0.5], [2900, 13, 0.25]],
  e:  [[530, 9, 1], [1840, 11, 0.45], [2480, 13, 0.3]],
  i:  [[300, 9, 1], [2300, 12, 0.4], [3000, 14, 0.25]],
  o:  [[450, 9, 1], [800, 11, 0.55], [2830, 13, 0.2]],
  u:  [[325, 9, 1], [700, 11, 0.35], [2530, 13, 0.15]],
  uh: [[640, 8, 1], [1190, 10, 0.5], [2390, 12, 0.25]],
};

// ---------------------------------------------------------------------
//  Voice: a short-lived bundle of nodes. Disconnects itself once every
//  source it started has ended. Also used as a node "builder" by loops,
//  ambience layers and music notes.
// ---------------------------------------------------------------------
class Voice {
  constructor(eng, dest = null, t = null) {
    this.eng = eng;
    this.ctx = eng.ctx;
    this.t = t ?? this.ctx.currentTime + 0.01;
    this.nodes = [];
    this.srcs = [];
    this.oscs = [];
    this.bufs = [];
    this.live = 0;
    this.dead = false;
    this.cleaned = false;
    this.input = this.gain(1);
    if (dest) this.input.connect(dest);
  }
  gain(v = 1) { const g = this.ctx.createGain(); g.gain.value = v; this.nodes.push(g); return g; }
  filter(type, f, q = 0.707) {
    const b = this.ctx.createBiquadFilter();
    b.type = type; b.frequency.value = clamp(f, 10, 22000); b.Q.value = q;
    this.nodes.push(b); return b;
  }
  osc(type, f) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = f;
    this.nodes.push(o); this.oscs.push(o); return o;
  }
  noiseSrc(kind = 'white', rate = 1, stereo = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.eng._noise(kind, stereo);
    s.loop = true; s.playbackRate.value = rate; s._base = rate;
    this.nodes.push(s); this.bufs.push(s); return s;
  }
  shaper(k) {
    const w = this.ctx.createWaveShaper();
    w.curve = this.eng._dist(k); w.oversample = '2x';
    this.nodes.push(w); return w;
  }
  pan(x) {
    if (!this.ctx.createStereoPanner) return this.gain(1);
    const p = this.ctx.createStereoPanner(); p.pan.value = clamp(x, -1, 1);
    this.nodes.push(p); return p;
  }
  start(src, t0, t1 = null) {
    this.srcs.push(src);
    this.live++;
    src.onended = () => { this.live--; if (this.live <= 0) this.cleanup(); };
    try {
      if (src.buffer) src.start(t0, Math.random() * src.buffer.duration * 0.9);
      else src.start(t0);
      if (t1 != null) src.stop(Math.max(t1, t0 + 0.001));
    } catch (e) { this.live--; }
    return src;
  }
  env(param, t, a, d, peak, hold = 0) {
    peak = Math.max(peak, 0.0002);
    param.setValueAtTime(0.0001, t);
    if (a > 0.0005) param.linearRampToValueAtTime(peak, t + a); else param.setValueAtTime(peak, t);
    if (hold > 0) param.setValueAtTime(peak, t + a + hold);
    param.exponentialRampToValueAtTime(0.0001, t + a + hold + Math.max(0.005, d));
  }
  // Oscillator with AD envelope. o: type f f2 glide a h d g shape ft ff q vib:[rate,depthHz] pan dest
  tone(t, o) {
    const a = o.a ?? 0.003, d = o.d ?? 0.2, h = o.h ?? 0, end = t + a + h + d + 0.05;
    const osc = this.osc(o.type || 'sine', o.f);
    if (o.f2 != null) {
      osc.frequency.setValueAtTime(o.f, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(5, o.f2), t + (o.glide ?? a + h + d));
    }
    if (o.vib) {
      const l = this.osc('sine', o.vib[0]), lg = this.gain(o.vib[1]);
      l.connect(lg); lg.connect(osc.frequency); this.start(l, t, end);
    }
    let node = osc;
    if (o.shape) { const w = this.shaper(o.shape); node.connect(w); node = w; }
    if (o.ft) { const fl = this.filter(o.ft, o.ff, o.q ?? 0.707); node.connect(fl); node = fl; }
    const g = this.gain(0);
    this.env(g.gain, t, a, d, o.g ?? 0.5, h);
    node.connect(g);
    let out = g;
    if (o.pan != null) { const p = this.pan(o.pan); g.connect(p); out = p; }
    out.connect(o.dest || this.input);
    this.start(osc, t, end);
    return osc;
  }
  // Filtered noise burst. o: kind rate stereo ft f f2 sweep fpath q ft2 ff2 q2 shape a h d g pan dest
  burst(t, o) {
    const a = o.a ?? 0.002, d = o.d ?? 0.15, h = o.h ?? 0, end = t + a + h + d + 0.05;
    const src = this.noiseSrc(o.kind || 'white', o.rate || 1, !!o.stereo);
    let node = src;
    if (o.ft) {
      const fl = this.filter(o.ft, o.f, o.q ?? 0.707);
      if (o.f2 != null) {
        fl.frequency.setValueAtTime(o.f, t);
        fl.frequency.exponentialRampToValueAtTime(clamp(o.f2, 20, 22000), t + (o.sweep ?? a + h + d));
      }
      if (o.fpath) {
        fl.frequency.setValueAtTime(o.f, t);
        for (const [dt, f] of o.fpath) fl.frequency.exponentialRampToValueAtTime(clamp(f, 20, 22000), t + dt);
      }
      node.connect(fl); node = fl;
    }
    if (o.ft2) { const f2 = this.filter(o.ft2, o.ff2, o.q2 ?? 0.707); node.connect(f2); node = f2; }
    if (o.shape) { const w = this.shaper(o.shape); node.connect(w); node = w; }
    const g = this.gain(0);
    this.env(g.gain, t, a, d, o.g ?? 0.5, h);
    node.connect(g);
    let out = g;
    if (o.pan != null) { const p = this.pan(o.pan); g.connect(p); out = p; }
    out.connect(o.dest || this.input);
    this.start(src, t, end);
    return g;
  }
  // Formant-filtered sawtooth "voice". o: f0 fm f1 dur vowel formant rough breath a r g dest
  vocal(t, o) {
    const dur = o.dur ?? 0.3, f0 = o.f0, f1 = o.f1 ?? f0, end = t + dur + 0.05;
    const osc = this.osc('sawtooth', f0);
    osc.frequency.setValueAtTime(f0, t);
    if (o.fm) osc.frequency.linearRampToValueAtTime(o.fm, t + dur * 0.3);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const jit = this.osc('sine', rand(5, 7.5)), jg = this.gain(f0 * 0.025);
    jit.connect(jg); jg.connect(osc.frequency);
    let exc = osc;
    if (o.rough) {
      const am = this.gain(0.55), l = this.osc('square', o.rough), lg = this.gain(0.45);
      l.connect(lg); lg.connect(am.gain); osc.connect(am); exc = am; this.start(l, t, end);
    }
    const mix = this.gain(o.g ?? 0.4);
    const forms = typeof o.vowel === 'string' ? VOWELS[o.vowel] || VOWELS.uh : (o.vowel || VOWELS.uh);
    for (const [f, q, gg] of forms) {
      const bp = this.filter('bandpass', f * (o.formant ?? 1), q), fg = this.gain(gg * 3.2);
      exc.connect(bp); bp.connect(fg); fg.connect(mix);
    }
    if (o.breath) {
      const n = this.noiseSrc('white'), bp = this.filter('bandpass', forms[1][0], 1.4), bg = this.gain(o.breath);
      n.connect(bp); bp.connect(bg); bg.connect(mix); this.start(n, t, end);
    }
    const env = this.gain(0), a = o.a ?? 0.02, r = o.r ?? 0.12;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(1, t + a);
    env.gain.setValueAtTime(1, t + Math.max(a, dur - r));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    mix.connect(env); env.connect(o.dest || this.input);
    this.start(osc, t, end); this.start(jit, t, end);
  }
  kill(fade = 0.05) {
    if (this.dead) return;
    this.dead = true;
    const now = this.ctx.currentTime;
    try {
      const g = this.input.gain;
      g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + fade);
    } catch (e) { /* ignore */ }
    for (const s of this.srcs) { try { s.stop(now + fade + 0.02); } catch (e) { /* already stopped */ } }
    if (this.live <= 0) this.cleanup();
  }
  cleanup() {
    if (this.cleaned) return;
    this.cleaned = true; this.dead = true;
    for (const n of this.nodes) { try { n.disconnect(); } catch (e) { /* ignore */ } }
    this.nodes.length = 0; this.srcs.length = 0; this.oscs.length = 0; this.bufs.length = 0;
  }
}

// =====================================================================
//  ONE-SHOTS   fn(v, t, p, e) -> duration (s). v = Voice, p = pitch.
//  dist = default audible distance (m) for positional playback.
// =====================================================================
const SOUNDS = {
  // ---------------- weather ----------------
  thunder: { send: 0.55, dist: 2000, fn(v, t, p) {
    v.burst(t, { ft: 'highpass', f: 1500 * p, a: 0.001, d: 0.35, g: 0.5 });
    for (let i = 0; i < 6; i++) v.burst(t + rand(0.01, 0.6), { ft: 'bandpass', f: rand(700, 3200) * p, q: 0.8, a: 0.001, d: rand(0.05, 0.2), g: rand(0.15, 0.35) });
    v.burst(t + 0.03, { kind: 'brown', ft: 'lowpass', f: 700 * p, f2: 110, sweep: 1.5, a: 0.02, d: 2.2, g: 0.85 });
    const n = v.noiseSrc('brown', p), lp = v.filter('lowpass', 190 * p, 0.6), g = v.gain(0);
    const end = t + rand(6.5, 8.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.75, t + 0.5);
    let tt = t + 0.5;
    while (tt < end - 1.3) { tt += rand(0.25, 0.9); g.gain.linearRampToValueAtTime(rand(0.2, 0.8) * Math.max(0.12, 1 - (tt - t) / (end - t)), tt); }
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    n.connect(lp); lp.connect(g); g.connect(v.input); v.start(n, t, end + 0.05);
    return end - t;
  } },
  thunder_far: { send: 0.7, dist: 3000, fn(v, t, p) {
    const n = v.noiseSrc('brown', p), lp = v.filter('lowpass', 150 * p, 0.5), g = v.gain(0);
    const end = t + rand(5, 7.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.55, t + rand(0.5, 1.0));
    let tt = t + 1;
    while (tt < end - 1.2) { tt += rand(0.35, 1.1); g.gain.linearRampToValueAtTime(rand(0.15, 0.55) * Math.max(0.15, 1 - (tt - t) / (end - t)), tt); }
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    n.connect(lp); lp.connect(g); g.connect(v.input); v.start(n, t, end + 0.05);
    return end - t;
  } },
  wave_crash: { bus: 'amb', send: 0.3, dist: 120, fn(v, t, p) {
    v.burst(t, { kind: 'pink', stereo: true, ft: 'bandpass', f: 700 * p, f2: 260, sweep: 2.4, q: 0.5, a: 0.7, d: 2.3, g: 0.6 });
    v.burst(t + 0.45, { kind: 'white', stereo: true, ft: 'bandpass', f: 3600 * p, q: 0.4, a: 0.6, d: 2.6, g: 0.22 });
    v.burst(t + 0.6, { kind: 'brown', ft: 'lowpass', f: 220, a: 0.2, d: 1.2, g: 0.45 });
    return 3.8;
  } },

  // ---------------- firearms ----------------
  gunshot_rifle: { vol: 1.45, send: 0.35, dist: 140, fn(v, t, p) {
    p *= rand(0.96, 1.04);
    v.burst(t, { ft: 'bandpass', f: 2600 * p, q: 0.8, a: 0.0005, d: 0.03, g: 0.9 });
    v.tone(t, { f: 160 * p, f2: 44, glide: 0.09, a: 0.001, d: 0.2, g: 0.75, shape: 6 });
    v.burst(t, { ft: 'lowpass', f: 6500, f2: 900, sweep: 0.28, a: 0.001, d: 0.38, g: 0.45 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 320, a: 0.002, d: 0.42, g: 0.6 });
    v.tone(t + 0.004, { type: 'square', f: 3200 * p, a: 0.0005, d: 0.012, g: 0.06 });
    v.burst(t + 0.09, { kind: 'pink', ft: 'lowpass', f: 1200, f2: 300, a: 0.03, d: 0.9, g: 0.12 });
    return 1.1;
  } },
  gunshot_pistol: { vol: 1.5, send: 0.3, dist: 110, fn(v, t, p) {
    p *= rand(0.96, 1.04);
    v.burst(t, { ft: 'bandpass', f: 3500 * p, q: 0.9, a: 0.0005, d: 0.025, g: 0.85 });
    v.tone(t, { f: 230 * p, f2: 70, glide: 0.06, a: 0.001, d: 0.13, g: 0.55, shape: 5 });
    v.burst(t, { ft: 'lowpass', f: 7000, f2: 1200, sweep: 0.2, a: 0.001, d: 0.26, g: 0.38 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 420, a: 0.002, d: 0.25, g: 0.4 });
    v.burst(t + 0.07, { kind: 'pink', ft: 'lowpass', f: 1400, f2: 400, a: 0.03, d: 0.6, g: 0.1 });
    return 0.8;
  } },
  gunshot_far: { vol: 1.6, send: 0.85, dist: 600, fn(v, t, p) {
    p *= rand(0.94, 1.06);
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 750 * p, a: 0.002, d: 0.28, g: 0.75 });
    v.burst(t, { ft: 'bandpass', f: 900 * p, q: 0.7, a: 0.001, d: 0.06, g: 0.3 });
    v.burst(t + 0.02, { kind: 'pink', ft: 'lowpass', f: 520, f2: 180, a: 0.02, d: 1.7, g: 0.3 });
    v.burst(t + rand(0.3, 0.45), { kind: 'brown', ft: 'lowpass', f: 450, a: 0.01, d: 0.5, g: 0.22 });
    v.burst(t + rand(0.75, 1.0), { kind: 'brown', ft: 'lowpass', f: 350, a: 0.02, d: 0.6, g: 0.12 });
    return 2.4;
  } },
  bow_release: { send: 0.12, dist: 25, fn(v, t, p) {
    v.tone(t, { type: 'triangle', f: 190 * p, f2: 118 * p, glide: 0.2, a: 0.001, d: 0.28, g: 0.32 });
    v.tone(t, { f: 95 * p, a: 0.001, d: 0.2, g: 0.28 });
    v.burst(t, { ft: 'bandpass', f: 1100, f2: 3200, sweep: 0.13, q: 1.2, a: 0.01, d: 0.16, g: 0.28 });
    v.burst(t, { ft: 'highpass', f: 3000, a: 0.0005, d: 0.02, g: 0.2 });
    return 0.45;
  } },
  arrow_hit: { send: 0.15, dist: 30, fn(v, t, p) {
    v.tone(t, { f: 250 * p, f2: 85, glide: 0.1, a: 0.001, d: 0.13, g: 0.55 });
    v.burst(t, { ft: 'bandpass', f: 1900 * p, q: 1.5, a: 0.0005, d: 0.04, g: 0.45 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 420, a: 0.001, d: 0.16, g: 0.4 });
    v.tone(t + 0.01, { type: 'triangle', f: 330 * p, vib: [38, 25], a: 0.002, d: 0.3, g: 0.08 });
    return 0.4;
  } },
  bullet_impact: { send: 0.2, dist: 40, fn(v, t, p) {
    p *= rand(0.85, 1.15);
    v.burst(t, { ft: 'bandpass', f: 2300 * p, q: 0.9, a: 0.0005, d: 0.06, g: 0.75 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 620, a: 0.001, d: 0.13, g: 0.5 });
    for (let i = 0; i < 4; i++) v.burst(t + rand(0.04, 0.3), { ft: 'highpass', f: rand(3000, 6000), a: 0.0005, d: rand(0.005, 0.02), g: rand(0.05, 0.15), pan: rand(-0.6, 0.6) });
    return 0.45;
  } },
  bullet_whiz: { send: 0.1, dist: 20, fn(v, t, p) {
    const side = chance(0.5) ? -1 : 1;
    const pn = v.pan(-0.8 * side); pn.connect(v.input);
    if (pn.pan) { pn.pan.setValueAtTime(-0.8 * side, t); pn.pan.linearRampToValueAtTime(0.8 * side, t + 0.25); }
    v.burst(t, { ft: 'bandpass', f: 5400 * p, f2: 1500 * p, sweep: 0.22, q: 3, a: 0.03, d: 0.2, g: 0.7, dest: pn });
    v.tone(t, { f: 3100 * p, f2: 1150 * p, glide: 0.22, a: 0.03, d: 0.18, g: 0.05, dest: pn });
    return 0.35;
  } },
  ricochet: { vol: 1.8, send: 0.3, dist: 60, fn(v, t, p) {
    p *= rand(0.9, 1.1);
    v.burst(t, { ft: 'bandpass', f: 3000 * p, q: 1, a: 0.0005, d: 0.04, g: 0.5 });
    v.tone(t + 0.01, { f: 2900 * p, f2: 880 * p, glide: 0.55, vib: [32, 70], a: 0.004, d: 0.55, g: 0.2 });
    return 0.8;
  } },

  // ---------------- footsteps ----------------
  footstep_sand: { vol: 1.7, send: 0.04, dist: 16, fn(v, t, p) {
    p *= rand(0.88, 1.12);
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: rand(650, 1050) * p, q: 0.8, a: 0.006, d: 0.09, g: 0.5 });
    v.burst(t + rand(0.015, 0.04), { ft: 'highpass', f: 3200 * p, a: 0.003, d: 0.05, g: 0.12 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 200, a: 0.004, d: 0.06, g: 0.3 });
    return 0.25;
  } },
  footstep_grass: { vol: 1.35, send: 0.04, dist: 16, fn(v, t, p) {
    p *= rand(0.88, 1.12);
    v.burst(t, { ft: 'bandpass', f: rand(2000, 3000) * p, q: 0.6, a: 0.012, d: 0.12, g: 0.3 });
    v.burst(t + rand(0.03, 0.06), { ft: 'bandpass', f: rand(3500, 5000) * p, q: 0.8, a: 0.01, d: 0.08, g: 0.15 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 180, a: 0.004, d: 0.06, g: 0.3 });
    return 0.3;
  } },
  footstep_rock: { send: 0.08, dist: 18, fn(v, t, p) {
    p *= rand(0.88, 1.12);
    v.tone(t, { f: 95 * p, f2: 60, glide: 0.05, a: 0.001, d: 0.07, g: 0.35 });
    v.burst(t, { ft: 'bandpass', f: 2900 * p, q: 1.2, a: 0.0008, d: 0.035, g: 0.4 });
    v.burst(t + 0.008, { ft: 'highpass', f: 5000 * p, a: 0.0005, d: 0.018, g: 0.18 });
    return 0.2;
  } },
  footstep_wood: { send: 0.1, dist: 18, fn(v, t, p) {
    p *= rand(0.9, 1.1);
    v.tone(t, { f: 150 * p, f2: 108, glide: 0.1, a: 0.001, d: 0.13, g: 0.45 });
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 460 * p, q: 3, a: 0.001, d: 0.11, g: 0.4 });
    v.burst(t, { ft: 'bandpass', f: 2400 * p, q: 1, a: 0.0005, d: 0.025, g: 0.15 });
    if (chance(0.25)) v.tone(t + 0.05, { type: 'triangle', f: rand(380, 600), vib: [9, 20], a: 0.05, d: 0.2, g: 0.025 });
    return 0.35;
  } },
  footstep_water: { vol: 1.4, send: 0.08, dist: 18, fn(v, t, p) {
    p *= rand(0.88, 1.12);
    v.burst(t, { ft: 'bandpass', f: 1100 * p, f2: 2700 * p, sweep: 0.12, q: 0.7, a: 0.01, d: 0.2, g: 0.45 });
    v.burst(t, { kind: 'pink', ft: 'lowpass', f: 700, a: 0.005, d: 0.12, g: 0.3 });
    for (let i = 0; i < 2; i++) { const f = rand(400, 800) * p; v.tone(t + rand(0.02, 0.1), { f, f2: f * 1.8, glide: 0.05, a: 0.002, d: 0.06, g: 0.07 }); }
    return 0.35;
  } },

  // ---------------- melee & gathering ----------------
  swing: { send: 0.05, dist: 15, fn(v, t, p) {
    p *= rand(0.92, 1.08);
    v.burst(t, { ft: 'bandpass', f: 450 * p, fpath: [[0.12, 2100 * p], [0.3, 650 * p]], q: 1.4, a: 0.09, d: 0.22, g: 0.55 });
    return 0.4;
  } },
  hit_wood: { send: 0.15, dist: 30, fn(v, t, p) {
    p *= rand(0.9, 1.1);
    v.tone(t, { f: 210 * p, f2: 160 * p, glide: 0.15, a: 0.001, d: 0.18, g: 0.5 });
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 620 * p, q: 4, a: 0.001, d: 0.15, g: 0.6 });
    v.burst(t, { ft: 'highpass', f: 2500, a: 0.0005, d: 0.03, g: 0.3 });
    return 0.4;
  } },
  hit_stone: { send: 0.15, dist: 30, fn(v, t, p) {
    p *= rand(0.9, 1.1);
    v.burst(t, { ft: 'highpass', f: 2500, a: 0.0005, d: 0.045, g: 0.55 });
    v.tone(t, { f: 1900 * p, a: 0.0005, d: 0.13, g: 0.11 });
    v.tone(t, { f: 2730 * p, a: 0.0005, d: 0.08, g: 0.07 });
    v.tone(t, { f: 125 * p, f2: 80, a: 0.001, d: 0.06, g: 0.3 });
    for (let i = 0; i < 3; i++) v.burst(t + rand(0.05, 0.25), { ft: 'bandpass', f: rand(2000, 4500), q: 2, a: 0.0005, d: 0.02, g: 0.08 });
    return 0.4;
  } },
  hit_flesh: { send: 0.08, dist: 25, fn(v, t, p) {
    p *= rand(0.9, 1.1);
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 360 * p, a: 0.002, d: 0.15, g: 0.85 });
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 950 * p, f2: 300, sweep: 0.12, q: 2, a: 0.004, d: 0.13, g: 0.35 });
    v.tone(t, { f: 90 * p, f2: 55, a: 0.001, d: 0.1, g: 0.45 });
    return 0.35;
  } },
  hit_metal: { send: 0.3, dist: 40, fn(v, t, p) {
    p *= rand(0.94, 1.06);
    const base = 430 * p;
    [[1, 0.2, 1.4], [2.41, 0.13, 1.0], [3.95, 0.09, 0.8], [5.8, 0.06, 0.55], [8.1, 0.04, 0.4]].forEach(([r, g, d]) =>
      v.tone(t, { f: base * r * rand(0.995, 1.005), a: 0.0008, d, g }));
    v.burst(t, { ft: 'bandpass', f: 4000, q: 1, a: 0.0005, d: 0.025, g: 0.4 });
    return 1.6;
  } },

  // ---------------- interaction ----------------
  pickup: { vol: 2.6, send: 0.05, fn(v, t, p) {
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 2400 * p, q: 0.6, a: 0.012, d: 0.1, g: 0.25 });
    v.tone(t + 0.01, { f: 1320 * p, a: 0.004, d: 0.14, g: 0.06 });
    v.tone(t + 0.06, { f: 1980 * p, a: 0.004, d: 0.16, g: 0.045 });
    return 0.35;
  } },
  craft: { send: 0.1, fn(v, t, p) {
    [0, 0.17, 0.36, 0.56].forEach((dt) => {
      v.tone(t + dt, { f: rand(170, 260) * p, f2: 120, glide: 0.08, a: 0.001, d: 0.09, g: 0.3 });
      v.burst(t + dt, { kind: 'pink', ft: 'bandpass', f: rand(900, 1500), q: 2, a: 0.001, d: 0.06, g: 0.25 });
    });
    v.burst(t, { ft: 'bandpass', f: 3000, q: 0.7, a: 0.15, d: 0.5, g: 0.1 });
    return 1.0;
  } },
  eat: { send: 0.03, fn(v, t, p) {
    [0, 0.23, 0.47].forEach((dt) => {
      v.burst(t + dt, { ft: 'bandpass', f: rand(1400, 2600) * p, q: 1, a: 0.005, d: 0.07, g: 0.32 });
      for (let i = 0; i < 3; i++) v.burst(t + dt + rand(0.01, 0.08), { ft: 'highpass', f: rand(3000, 6000), a: 0.0005, d: 0.01, g: 0.1 });
      v.burst(t + dt, { kind: 'brown', ft: 'lowpass', f: 300, a: 0.01, d: 0.08, g: 0.25 });
    });
    return 0.75;
  } },
  drink: { send: 0.03, fn(v, t, p) {
    [0, 0.36, 0.72].forEach((dt) => {
      v.burst(t + dt, { kind: 'brown', ft: 'lowpass', f: 520 * p, a: 0.02, d: 0.16, g: 0.5 });
      v.tone(t + dt + 0.03, { f: 240 * p, f2: 430 * p, glide: 0.08, a: 0.004, d: 0.1, g: 0.14 });
    });
    return 1.05;
  } },
  bandage: { vol: 1.5, send: 0.05, fn(v, t, p) {
    const n = v.noiseSrc('white'), bp = v.filter('bandpass', 2200 * p, 1.2), am = v.gain(0.5);
    const lfo = v.osc('sawtooth', 42), lg = v.gain(0.5);
    lfo.frequency.setValueAtTime(42, t); lfo.frequency.linearRampToValueAtTime(16, t + 0.55);
    lfo.connect(lg); lg.connect(am.gain);
    const g = v.gain(0); v.env(g.gain, t, 0.02, 0.5, 0.45, 0.05);
    n.connect(bp); bp.connect(am); am.connect(g); g.connect(v.input);
    v.start(n, t, t + 0.65); v.start(lfo, t, t + 0.65);
    return 0.75;
  } },
  repair: { send: 0.18, fn(v, t, p) {
    for (let b = 0; b < 2; b++) for (let i = 0; i < 7; i++)
      v.burst(t + b * 0.5 + i * 0.055, { ft: 'bandpass', f: 3300 * p, q: 4, a: 0.0005, d: 0.014, g: 0.4 });
    const c = t + 1.0;
    [[1, 0.15, 0.6], [2.6, 0.08, 0.4], [4.1, 0.05, 0.3]].forEach(([r, g, d]) => v.tone(c, { f: 520 * p * r, a: 0.001, d, g }));
    v.burst(c, { ft: 'bandpass', f: 2500, q: 1, a: 0.0005, d: 0.03, g: 0.3 });
    return 1.7;
  } },
  reload: { send: 0.08, fn(v, t, p) {
    v.burst(t, { ft: 'bandpass', f: 3500 * p, q: 2, a: 0.0005, d: 0.025, g: 0.5 });
    v.tone(t, { f: 1800 * p, a: 0.0005, d: 0.02, g: 0.08 });
    v.burst(t + 0.45, { kind: 'pink', ft: 'bandpass', f: 1400 * p, q: 2, a: 0.001, d: 0.05, g: 0.6 });
    v.tone(t + 0.45, { f: 260 * p, a: 0.001, d: 0.05, g: 0.3 });
    v.burst(t + 0.7, { ft: 'bandpass', f: 2200, f2: 4200, sweep: 0.08, q: 1.5, a: 0.01, d: 0.1, g: 0.35 });
    v.burst(t + 0.84, { ft: 'bandpass', f: 2900 * p, q: 2.5, a: 0.0005, d: 0.03, g: 0.55 });
    v.tone(t + 0.84, { f: 210 * p, a: 0.001, d: 0.06, g: 0.25 });
    return 1.0;
  } },
  empty_click: { vol: 2, send: 0.04, fn(v, t, p) {
    v.burst(t, { ft: 'bandpass', f: 4000 * p, q: 3, a: 0.0005, d: 0.015, g: 0.5 });
    v.tone(t, { f: 2400 * p, a: 0.0005, d: 0.012, g: 0.08 });
    return 0.12;
  } },

  // ---------------- UI ----------------
  ui_hover: { vol: 3, send: 0, fn(v, t, p) { v.tone(t, { f: 2200 * p, a: 0.002, d: 0.04, g: 0.045 }); return 0.08; } },
  ui_click: { vol: 2.2, send: 0.02, fn(v, t, p) {
    v.tone(t, { f: 1400 * p, f2: 900 * p, glide: 0.03, a: 0.001, d: 0.05, g: 0.11 });
    v.burst(t, { ft: 'bandpass', f: 3000, q: 1.5, a: 0.0005, d: 0.01, g: 0.1 });
    v.tone(t, { f: 120, a: 0.001, d: 0.05, g: 0.1 });
    return 0.12;
  } },
  ui_back: { vol: 2.2, send: 0.02, fn(v, t, p) {
    v.tone(t, { f: 900 * p, f2: 560 * p, glide: 0.07, a: 0.001, d: 0.08, g: 0.1 });
    v.tone(t, { f: 100, a: 0.001, d: 0.05, g: 0.08 });
    return 0.12;
  } },
  ui_open: { vol: 2.4, send: 0.08, fn(v, t, p) {
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 900 * p, f2: 2400 * p, sweep: 0.18, q: 1, a: 0.05, d: 0.2, g: 0.16 });
    v.tone(t + 0.08, { f: 660 * p, a: 0.004, d: 0.22, g: 0.05 });
    return 0.4;
  } },
  objective: { send: 0.45, fn(v, t, p) {
    [74, 81, 86].forEach((m, i) => {
      const tt = t + i * 0.13, f = mtof(m) * p;
      const car = v.osc('sine', f), mod = v.osc('sine', f * 3.5), mg = v.gain(0);
      mg.gain.setValueAtTime(f * 1.6, tt); mg.gain.exponentialRampToValueAtTime(f * 0.05, tt + 0.8);
      mod.connect(mg); mg.connect(car.frequency);
      const g = v.gain(0); v.env(g.gain, tt, 0.004, 1.6, 0.11);
      car.connect(g); g.connect(v.input);
      v.start(car, tt, tt + 1.7); v.start(mod, tt, tt + 1.7);
    });
    v.tone(t, { f: mtof(50) * p, a: 0.05, d: 1.5, g: 0.08 });
    return 2.1;
  } },
  heartbeat: { send: 0.02, fn(v, t, p) {
    v.tone(t, { f: 62 * p, f2: 44, glide: 0.12, a: 0.004, d: 0.15, g: 0.7 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 130, a: 0.004, d: 0.1, g: 0.4 });
    v.tone(t + 0.22, { f: 56 * p, f2: 40, glide: 0.1, a: 0.004, d: 0.13, g: 0.5 });
    return 0.5;
  } },

  // ---------------- player body ----------------
  hurt: { send: 0.05, dist: 15, fn(v, t, p) {
    p *= rand(0.94, 1.06);
    v.vocal(t, { f0: 175 * p, fm: 190 * p, f1: 118 * p, dur: 0.3, vowel: 'uh', g: 0.3, breath: 0.25, rough: 31 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 300, a: 0.002, d: 0.12, g: 0.45 });
    return 0.45;
  } },
  death: { send: 0.15, dist: 20, fn(v, t, p) {
    v.vocal(t, { f0: 165 * p, fm: 180 * p, f1: 82 * p, dur: 0.95, vowel: 'a', g: 0.28, breath: 0.3, rough: 23, r: 0.5 });
    v.burst(t + 0.75, { kind: 'brown', ft: 'lowpass', f: 260, a: 0.003, d: 0.32, g: 0.7 });
    v.tone(t + 0.75, { f: 72, f2: 40, a: 0.002, d: 0.25, g: 0.4 });
    return 1.4;
  } },
  jump: { vol: 3.5, send: 0.03, dist: 12, fn(v, t, p) {
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 600 * p, f2: 1300 * p, sweep: 0.15, q: 1, a: 0.03, d: 0.15, g: 0.2 });
    v.burst(t, { ft: 'bandpass', f: 1400 * p, q: 1.5, a: 0.02, d: 0.13, g: 0.07 });
    return 0.3;
  } },
  land: { send: 0.05, dist: 15, fn(v, t, p) {
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 320 * p, a: 0.002, d: 0.16, g: 0.6 });
    v.tone(t, { f: 82 * p, f2: 50, a: 0.001, d: 0.1, g: 0.35 });
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 850, q: 0.9, a: 0.003, d: 0.1, g: 0.2 });
    return 0.3;
  } },
  gasp: { vol: 2.5, send: 0.05, dist: 12, fn(v, t, p) {
    v.burst(t, { ft: 'bandpass', f: 850 * p, f2: 1400 * p, sweep: 0.5, q: 3, a: 0.06, d: 0.45, g: 0.45, ft2: 'lowpass', ff2: 4000 });
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 2600 * p, q: 2, a: 0.08, d: 0.4, g: 0.12 });
    v.vocal(t + 0.05, { f0: 210 * p, f1: 260 * p, dur: 0.35, vowel: 'a', g: 0.05, breath: 0.6 });
    return 0.7;
  } },

  // ---------------- water ----------------
  splash_small: { send: 0.1, dist: 25, fn(v, t, p) {
    v.burst(t, { ft: 'bandpass', f: 1500 * p, f2: 3600 * p, sweep: 0.1, q: 0.8, a: 0.005, d: 0.32, g: 0.5 });
    v.burst(t, { kind: 'pink', ft: 'lowpass', f: 950, a: 0.004, d: 0.26, g: 0.35 });
    for (let i = 0; i < 3; i++) { const f = rand(500, 950) * p; v.tone(t + rand(0.03, 0.25), { f, f2: f * 1.7, glide: 0.05, a: 0.002, d: 0.06, g: 0.07 }); }
    return 0.55;
  } },
  splash_big: { send: 0.25, dist: 80, fn(v, t, p) {
    v.tone(t, { f: 95 * p, f2: 38, glide: 0.25, a: 0.004, d: 0.32, g: 0.7 });
    v.burst(t, { ft: 'bandpass', f: 900 * p, f2: 2600 * p, sweep: 0.3, q: 0.7, a: 0.01, d: 1.25, g: 0.7, stereo: true });
    v.burst(t, { kind: 'pink', ft: 'lowpass', f: 1300 * p, f2: 280, sweep: 1.6, a: 0.04, d: 1.8, g: 0.5 });
    v.burst(t + 0.15, { ft: 'highpass', f: 3000, a: 0.2, d: 1.3, g: 0.2, stereo: true });
    for (let i = 0; i < 8; i++) { const f = rand(380, 1100) * p; v.tone(t + rand(0.1, 1.2), { f, f2: f * 1.8, glide: 0.05, a: 0.002, d: 0.07, g: 0.06, pan: rand(-0.7, 0.7) }); }
    return 2.3;
  } },

  // ---------------- fishing ----------------
  // the rod whipping through the air, then line hissing off the spool
  rod_cast: { send: 0.05, dist: 12, fn(v, t, p) {
    v.burst(t, { ft: 'bandpass', f: 450 * p, f2: 1900 * p, sweep: 0.16, q: 1.4, a: 0.05, d: 0.18, g: 0.45 });
    v.burst(t + 0.1, { ft: 'highpass', f: 5200, a: 0.02, d: 0.75, g: 0.1 });
    let c = t + 0.1;
    for (let i = 0; i < 12; i++) { v.burst(c, { ft: 'bandpass', f: rand(3300, 4000), q: 5, a: 0.0004, d: 0.007, g: 0.1 * (1 - i / 14) }); c += 0.03 + i * 0.012; }
    return 1;
  } },
  // a small float landing: a plip and a couple of bubbles
  bobber_plop: { send: 0.08, dist: 30, fn(v, t, p) {
    v.tone(t, { f: 700 * p, f2: 1500 * p, glide: 0.04, a: 0.002, d: 0.07, g: 0.28 });
    v.burst(t, { kind: 'pink', ft: 'lowpass', f: 1500, a: 0.002, d: 0.09, g: 0.3 });
    for (let i = 0; i < 2; i++) { const f = rand(900, 1500) * p; v.tone(t + rand(0.05, 0.18), { f, f2: f * 1.6, glide: 0.04, a: 0.002, d: 0.045, g: 0.06 }); }
    return 0.35;
  } },
  // a fish mouthing the bait: the float ticks on the water
  fish_nibble: { send: 0.06, dist: 22, fn(v, t, p) {
    v.tone(t, { f: 1100 * p, f2: 1700 * p, glide: 0.03, a: 0.001, d: 0.035, g: 0.12 });
    v.burst(t, { ft: 'bandpass', f: 1800, q: 1.5, a: 0.001, d: 0.04, g: 0.12 });
    if (chance(0.5)) v.tone(t + 0.09, { f: 1300 * p, f2: 2000 * p, glide: 0.03, a: 0.001, d: 0.03, g: 0.08 });
    return 0.2;
  } },
  // the take: the float sucked under with a bloop
  fish_take: { send: 0.1, dist: 30, fn(v, t, p) {
    v.tone(t, { f: 320 * p, f2: 140 * p, glide: 0.12, a: 0.004, d: 0.17, g: 0.38 });
    v.burst(t, { ft: 'bandpass', f: 800 * p, f2: 300, sweep: 0.2, q: 1.2, a: 0.004, d: 0.24, g: 0.32 });
    for (let i = 0; i < 4; i++) { const f = rand(450, 1000) * p; v.tone(t + rand(0.06, 0.35), { f, f2: f * 1.7, glide: 0.05, a: 0.002, d: 0.05, g: 0.06 }); }
    return 0.5;
  } },
  // line parting under load: a crack and the rod whipping back
  line_snap: { send: 0.06, dist: 15, fn(v, t, p) {
    v.burst(t, { ft: 'highpass', f: 2600, a: 0.0004, d: 0.035, g: 0.9 });
    v.tone(t, { type: 'sawtooth', f: 2100 * p, f2: 420, glide: 0.06, ft: 'bandpass', ff: 1600, q: 2, a: 0.001, d: 0.07, g: 0.25 });
    v.tone(t + 0.01, { type: 'triangle', f: 190 * p, f2: 120, glide: 0.3, a: 0.002, d: 0.32, g: 0.14, vib: [26, 12] });
    v.burst(t + 0.02, { ft: 'bandpass', f: 900, f2: 300, sweep: 0.2, q: 1, a: 0.01, d: 0.2, g: 0.25 });
    return 0.5;
  } },
  // a beaten fish thrashing at the surface
  fish_thrash: { send: 0.1, dist: 35, fn(v, t, p) {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const tt = t + i * rand(0.07, 0.14);
      v.burst(tt, { ft: 'bandpass', f: rand(1000, 2400) * p, q: 0.9, a: 0.003, d: rand(0.06, 0.14), g: rand(0.25, 0.45) });
      v.burst(tt, { kind: 'pink', ft: 'lowpass', f: 700, a: 0.002, d: 0.08, g: 0.25 });
    }
    for (let i = 0; i < 3; i++) { const f = rand(500, 1100) * p; v.tone(t + rand(0.05, 0.4), { f, f2: f * 1.7, glide: 0.04, a: 0.002, d: 0.05, g: 0.05 }); }
    return 0.6;
  } },
  // a fish kicking in your hands: wet slaps
  fish_flop: { send: 0.04, dist: 10, fn(v, t, p) {
    let tt = t;
    for (let i = 0; i < 4; i++) {
      v.burst(tt, { kind: 'pink', ft: 'lowpass', f: rand(800, 1300) * p, a: 0.002, d: rand(0.04, 0.07), g: 0.4 * (1 - i * 0.18) });
      v.tone(tt, { f: rand(120, 170) * p, a: 0.002, d: 0.04, g: 0.12 * (1 - i * 0.2) });
      tt += rand(0.11, 0.22);
    }
    return 0.9;
  } },
  // lifting a wet rattan trap: the weave creaks, water pours out of it
  trap_check: { send: 0.1, dist: 20, fn(v, t, p) {
    v.burst(t, { ft: 'bandpass', f: 620 * p, q: 7, fpath: [[0.12, 780 * p], [0.25, 560 * p], [0.38, 700 * p]], a: 0.04, h: 0.2, d: 0.15, g: 0.18 });
    v.burst(t + 0.15, { ft: 'bandpass', f: 1700, q: 0.8, ft2: 'lowpass', ff2: 3500, a: 0.08, h: 0.25, d: 0.5, g: 0.28 });
    for (let i = 0; i < 6; i++) { const f = rand(700, 1600); v.tone(t + rand(0.3, 1.1), { f, f2: f * 1.5, glide: 0.04, a: 0.002, d: 0.05, g: 0.05 }); }
    return 1.2;
  } },

  // ---------------- wildlife ----------------
  // brown noddy's low rasping "karrk", or the white tern's nasal, buzzy "heech heech"
  tern_call: { bus: 'amb', send: 0.25, dist: 45, fn(v, t, p) {
    if (chance(0.5)) {
      const f = rand(380, 520) * p;
      v.tone(t, { type: 'sawtooth', f, f2: f * 0.78, glide: 0.2, ft: 'bandpass', ff: f * 3.2, q: 2.2, a: 0.012, d: 0.22, g: 0.32, vib: [rand(55, 75), f * 0.12] });
      return 0.4;
    }
    const n = 1 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) { const f = rand(1500, 1900) * p; v.tone(t + i * rand(0.16, 0.24), { type: 'square', f, f2: f * 1.12, glide: 0.08, ft: 'bandpass', ff: f * 1.5, q: 3, a: 0.006, d: 0.1, g: 0.16, vib: [rand(90, 130), f * 0.05] }); }
    return 0.8;
  } },
  // brown booby: the male's thin descending whistle, the female's honking quack
  booby_call: { bus: 'amb', send: 0.25, dist: 50, fn(v, t, p) {
    if (chance(0.5)) { const f = rand(1900, 2400) * p; v.tone(t, { f, f2: f * 0.7, glide: 0.45, a: 0.03, d: 0.45, g: 0.15, vib: [rand(6, 9), 40] }); return 0.6; }
    const n = 2 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) { const f = rand(240, 320) * p; v.tone(t + i * 0.22, { type: 'sawtooth', f, f2: f * 0.85, glide: 0.12, ft: 'bandpass', ff: 900, q: 1.6, a: 0.01, d: 0.13, g: 0.28 }); }
    return 1;
  } },
  // Pacific golden plover's "chu-weet", or a wandering tattler's ringing trill
  plover_call: { bus: 'amb', send: 0.2, dist: 40, fn(v, t, p) {
    if (chance(0.6)) {
      v.tone(t, { f: 2300 * p, f2: 2100 * p, glide: 0.06, a: 0.005, d: 0.07, g: 0.18 });
      v.tone(t + 0.1, { f: 2500 * p, f2: 3500 * p, glide: 0.12, a: 0.01, d: 0.14, g: 0.24 });
      return 0.4;
    }
    const n = 5 + ((Math.random() * 5) | 0), f = rand(2600, 3000) * p;
    for (let i = 0; i < n; i++) v.tone(t + i * 0.065, { f: f * (1 - i * 0.012), a: 0.003, d: 0.04, g: 0.16 });
    return 0.8;
  } },
  // reef heron flushed: a harsh, guttural "kraak"
  heron_croak: { bus: 'amb', send: 0.3, dist: 70, fn(v, t, p) {
    const f = rand(300, 380) * p;
    v.tone(t, { type: 'sawtooth', f, f2: f * 0.75, glide: 0.3, ft: 'bandpass', ff: 800, q: 1.2, a: 0.01, d: 0.32, g: 0.42, vib: [rand(28, 40), f * 0.25] });
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 1200, q: 1, a: 0.01, d: 0.25, g: 0.1 });
    return 0.6;
  } },
  // a flock lifting off: a clatter of wingbeats falling away
  bird_flush: { bus: 'amb', send: 0.15, dist: 35, fn(v, t, p) {
    const n = 10 + ((Math.random() * 8) | 0), rate = rand(11, 16) / p;
    for (let i = 0; i < n; i++) {
      const tt = t + (i / rate) * rand(0.85, 1.15);
      v.burst(tt, { kind: 'pink', ft: 'bandpass', f: rand(700, 1400) * p, q: 0.8, a: 0.004, d: 0.05, g: 0.5 * (1 - i / n) ** 1.2 + 0.05, pan: rand(-0.4, 0.4) });
    }
    return 1.2;
  } },
  // flying foxes squabbling: shrill squeaks and scolding chatter
  bat_chitter: { bus: 'amb', send: 0.2, dist: 40, fn(v, t, p) {
    const n = 3 + ((Math.random() * 6) | 0);
    let tt = t;
    for (let i = 0; i < n; i++) {
      const f = rand(1700, 3200) * p, d = rand(0.04, 0.16);
      v.tone(tt, { type: chance(0.5) ? 'sawtooth' : 'square', f, f2: f * rand(0.7, 1.3), glide: d, ft: 'bandpass', ff: f * 1.4, q: 2, a: 0.004, d, g: 0.2, vib: [rand(40, 90), f * 0.06] });
      tt += d + rand(0.01, 0.09);
    }
    return tt - t + 0.2;
  } },
  // a ship's whistle far out to sea: two deep reeds a fifth apart
  ship_horn: { bus: 'amb', send: 0.6, dist: 1500, fn(v, t, p) {
    const d = rand(2.6, 3.4);
    for (const [f, g] of [[72 * p, 0.5], [108 * p, 0.35], [144 * p, 0.12]]) v.tone(t, { type: 'sawtooth', f, ft: 'lowpass', ff: 520, q: 0.9, a: 0.15, h: d, d: 0.9, g, vib: [4.5, 0.4] });
    return d + 1.2;
  } },

  // ---------------- destruction ----------------
  explosion: { send: 0.6, dist: 250, fn(v, t, p) {
    v.tone(t, { f: 75 * p, f2: 24, glide: 0.55, a: 0.003, d: 0.95, g: 0.95, shape: 4 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 1000 * p, f2: 140, sweep: 2.0, a: 0.004, d: 3.1, g: 0.95, stereo: true });
    v.burst(t, { ft: 'lowpass', f: 5500, f2: 600, sweep: 0.6, a: 0.001, d: 0.75, g: 0.65, stereo: true });
    for (let i = 0; i < 12; i++) v.burst(t + rand(0.15, 1.8), { ft: 'bandpass', f: rand(1500, 5000), q: 1.5, a: 0.0008, d: rand(0.01, 0.05), g: rand(0.05, 0.18), pan: rand(-0.8, 0.8) });
    return 3.6;
  } },
  metal_creak: { send: 0.35, dist: 50, fn(v, t, p) {
    const o = v.osc('sawtooth', 58 * p);
    o.frequency.setValueAtTime(58 * p, t);
    let tt = t; while (tt < t + 1.5) { tt += rand(0.12, 0.35); o.frequency.linearRampToValueAtTime(rand(45, 95) * p, tt); }
    const b1 = v.filter('bandpass', 620 * p, 12), b2 = v.filter('bandpass', 1350 * p, 14), b3 = v.filter('bandpass', 260 * p, 8);
    const g = v.gain(0); v.env(g.gain, t, 0.3, 1.3, 0.55, 0.2);
    o.connect(b1); o.connect(b2); o.connect(b3); b1.connect(g); b2.connect(g); b3.connect(g); g.connect(v.input);
    v.start(o, t, t + 1.9);
    return 2.0;
  } },
  metal_tear: { send: 0.35, dist: 60, fn(v, t, p) {
    v.burst(t, { ft: 'bandpass', f: 1900 * p, f2: 600, sweep: 1.0, q: 3, a: 0.05, d: 1.0, g: 0.55 });
    v.tone(t, { type: 'sawtooth', f: 950 * p, f2: 280 * p, glide: 1.0, ft: 'bandpass', ff: 1500 * p, q: 7, a: 0.03, d: 1.0, g: 0.3 });
    for (let i = 0; i < 4; i++) v.burst(t + rand(0.1, 1.0), { ft: 'bandpass', f: rand(800, 3000), q: 3, a: 0.001, d: rand(0.03, 0.08), g: rand(0.15, 0.35) });
    v.tone(t + 1.0, { f: 470 * p, a: 0.001, d: 0.7, g: 0.1 });
    return 1.8;
  } },

  // ---------------- creatures & people ----------------
  enemy_alert: { send: 0.25, dist: 60, fn(v, t, p) {
    p *= rand(0.9, 1.1);
    v.vocal(t, { f0: 210 * p, fm: 265 * p, f1: 175 * p, dur: 0.34, vowel: 'e', g: 0.38, breath: 0.15, a: 0.01, rough: 0 });
    if (chance(0.6)) v.vocal(t + 0.42, { f0: 230 * p, f1: 160 * p, dur: 0.28, vowel: chance(0.5) ? 'a' : 'o', g: 0.3, breath: 0.15, a: 0.012 });
    return 0.8;
  } },
  boar_grunt: { send: 0.1, dist: 28, fn(v, t, p) {
    p *= rand(0.9, 1.1);
    const n = chance(0.5) ? 2 : 1;
    for (let i = 0; i < n; i++) {
      v.vocal(t + i * 0.32, { f0: 88 * p, f1: 68 * p, dur: 0.26, vowel: 'o', formant: 0.7, g: 0.4, breath: 0.4, rough: rand(28, 40) });
      v.burst(t + i * 0.32, { kind: 'brown', ft: 'lowpass', f: 420, a: 0.01, d: 0.2, g: 0.3 });
    }
    return 0.75;
  } },
  boar_squeal: { send: 0.15, dist: 45, fn(v, t, p) {
    p *= rand(0.92, 1.08);
    v.vocal(t, { f0: 620 * p, fm: 920 * p, f1: 480 * p, dur: 0.7, vowel: 'e', formant: 1.4, g: 0.3, breath: 0.2, rough: 55, a: 0.03, r: 0.2 });
    return 0.8;
  } },
  crab_click: { send: 0.03, dist: 8, fn(v, t, p) {
    let tt = t; const n = 3 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) { v.burst(tt, { ft: 'highpass', f: rand(4000, 6500) * p, a: 0.0003, d: 0.008, g: rand(0.2, 0.35) }); tt += rand(0.04, 0.09); }
    return tt - t + 0.05;
  } },

  // ---------------- prehistoric animals ----------------
  // Big throats are several detuned, growling voices an octave or two below speech with a long breath over them.
  rex_roar: { vol: 1.5, send: 0.6, dist: 420, fn(v, t, p) {
    p *= rand(0.94, 1.06); const d = 2.5;
    v.vocal(t, { f0: 62 * p, fm: 118 * p, f1: 44 * p, dur: d, vowel: 'a', formant: 0.62, g: 0.75, breath: 0.30, rough: rand(23, 29), a: 0.10, r: 1.0 });
    v.vocal(t + 0.03, { f0: 93 * p, fm: 171 * p, f1: 60 * p, dur: d * 0.92, vowel: 'o', formant: 0.5, g: 0.55, breath: 0.1, rough: rand(31, 38), a: 0.14, r: 1.0 });
    v.vocal(t + 0.10, { f0: 236 * p, fm: 410 * p, f1: 150 * p, dur: d * 0.62, vowel: 'e', formant: 0.8, g: 0.16, breath: 0.2, rough: 47, a: 0.12, r: 0.7 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 180, f2: 620, sweep: 0.7, a: 0.15, h: 0.9, d: 1.5, g: 0.75, shape: 3 });
    v.burst(t + 0.1, { kind: 'pink', ft: 'bandpass', f: 700, f2: 340, sweep: 2, q: 0.6, a: 0.2, h: 0.7, d: 1.3, g: 0.30 });
    return d + 0.5;
  } },
  rex_growl: { vol: 1.3, send: 0.3, dist: 110, fn(v, t, p) {
    p *= rand(0.9, 1.08); const d = rand(1.2, 1.9);
    v.vocal(t, { f0: 38 * p, fm: 46 * p, f1: 33 * p, dur: d, vowel: 'o', formant: 0.55, g: 0.7, breath: 0.35, rough: rand(15, 21), a: 0.25, r: 0.6 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 210, a: 0.25, h: d * 0.4, d: d * 0.6, g: 0.5 });
    return d + 0.3;
  } },
  raptor_call: { vol: 1.2, send: 0.5, dist: 220, fn(v, t, p) {
    p *= rand(0.92, 1.1);
    v.vocal(t, { f0: 300 * p, fm: 760 * p, f1: 420 * p, dur: 0.62, vowel: 'e', formant: 1.15, g: 0.34, breath: 0.22, rough: rand(58, 72), a: 0.04, r: 0.22 });
    v.vocal(t + 0.62, { f0: 520 * p, fm: 690 * p, f1: 240 * p, dur: 0.5, vowel: 'a', formant: 1.05, g: 0.28, breath: 0.25, rough: rand(44, 58), a: 0.03, r: 0.28 });
    return 1.3;
  } },
  raptor_chirp: { send: 0.25, dist: 70, fn(v, t, p) {
    const n = 2 + ((Math.random() * 4) | 0); let tt = t;
    for (let i = 0; i < n; i++) { const f = rand(460, 640) * p; v.vocal(tt, { f0: f, fm: f * 1.35, f1: f * 0.8, dur: 0.08, vowel: 'i', formant: 1.1, g: 0.26, breath: 0.15, rough: 80, a: 0.006, r: 0.04 }); tt += rand(0.09, 0.17); }
    return tt - t + 0.2;
  } },
  raptor_snarl: { vol: 1.2, send: 0.2, dist: 60, fn(v, t, p) {
    p *= rand(0.9, 1.1);
    v.vocal(t, { f0: 150 * p, fm: 240 * p, f1: 120 * p, dur: 0.48, vowel: 'a', formant: 0.95, g: 0.42, breath: 0.5, rough: rand(36, 48), a: 0.03, r: 0.2 });
    v.burst(t, { ft: 'bandpass', f: 1500 * p, f2: 900, sweep: 0.4, q: 0.8, a: 0.04, d: 0.4, g: 0.14 });
    return 0.7;
  } },
  trike_bellow: { vol: 1.3, send: 0.45, dist: 190, fn(v, t, p) {
    p *= rand(0.92, 1.08); const d = 1.5;
    v.vocal(t, { f0: 74 * p, fm: 104 * p, f1: 58 * p, dur: d, vowel: 'o', formant: 0.62, g: 0.7, breath: 0.2, rough: rand(26, 33), a: 0.12, r: 0.5 });
    v.vocal(t + 0.05, { f0: 150 * p, fm: 210 * p, f1: 112 * p, dur: d * 0.8, vowel: 'u', formant: 0.7, g: 0.3, a: 0.12, r: 0.5 });
    return d + 0.4;
  } },
  // the crest is a resonating tube: a hollow two-note trombone
  para_horn: { vol: 1.2, send: 0.7, dist: 420, fn(v, t, p) {
    p *= rand(0.95, 1.05);
    for (const [dt, f, d, g] of [[0, 98, 0.9, 0.4], [0.85, 131, 1.6, 0.5]]) {
      v.tone(t + dt, { type: 'sawtooth', f: f * p * 0.94, f2: f * p, glide: 0.25, a: 0.16, h: d * 0.5, d: d * 0.5, g: g * 0.5, ft: 'lowpass', ff: 560, q: 3.2, vib: [4.6, 1.6] });
      v.tone(t + dt, { type: 'triangle', f: f * 2 * p, a: 0.2, h: d * 0.4, d: d * 0.5, g: g * 0.35, vib: [4.6, 3] });
      v.tone(t + dt, { type: 'sine', f: f * 3.01 * p, a: 0.25, h: d * 0.3, d: d * 0.5, g: g * 0.12 });
    }
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 420, q: 1.5, a: 0.2, h: 1.0, d: 1.0, g: 0.07 });
    return 2.8;
  } },
  bronto_moan: { vol: 1.5, send: 0.8, dist: 600, fn(v, t, p) {
    p *= rand(0.94, 1.06); const d = 3.4;
    v.vocal(t, { f0: 46 * p, fm: 71 * p, f1: 39 * p, dur: d, vowel: 'u', formant: 0.6, g: 0.8, breath: 0.12, a: 0.5, r: 1.3 });
    v.tone(t, { type: 'sine', f: 92 * p, f2: 70 * p, a: 0.6, h: 1.1, d: 1.7, g: 0.5, vib: [3.1, 2] });
    v.tone(t + 0.3, { type: 'triangle', f: 184 * p, f2: 150 * p, a: 0.6, h: 0.6, d: 1.8, g: 0.14, vib: [3.1, 4] });
    return d + 0.5;
  } },
  ptera_screech: { vol: 1.1, send: 0.6, dist: 320, fn(v, t, p) {
    p *= rand(0.92, 1.1); const n = chance(0.5) ? 2 : 1;
    for (let i = 0; i < n; i++) v.vocal(t + i * 0.55, { f0: 560 * p, fm: 1180 * p, f1: 640 * p, dur: 0.5, vowel: 'i', formant: 1.3, g: 0.26, breath: 0.3, rough: rand(66, 88), a: 0.03, r: 0.25 });
    return 0.6 * n + 0.3;
  } },
  dodo_coo: { send: 0.15, dist: 45, fn(v, t, p) {
    p *= rand(0.9, 1.15); let tt = t; const n = 2 + ((Math.random() * 2) | 0);
    for (let i = 0; i < n; i++) { v.vocal(tt, { f0: 250 * p, fm: 330 * p, f1: 215 * p, dur: 0.22, vowel: 'u', formant: 0.95, g: 0.34, breath: 0.06, a: 0.03, r: 0.1 }); tt += rand(0.24, 0.34); }
    return tt - t + 0.2;
  } },
  dodo_squawk: { vol: 1.1, send: 0.15, dist: 60, fn(v, t, p) {
    p *= rand(0.9, 1.15);
    v.vocal(t, { f0: 420 * p, fm: 700 * p, f1: 330 * p, dur: 0.34, vowel: 'a', formant: 1.2, g: 0.34, breath: 0.2, rough: 70, a: 0.01, r: 0.14 });
    return 0.5;
  } },
  dino_step: { vol: 1.5, send: 0.2, dist: 130, fn(v, t, p) {
    v.tone(t, { type: 'sine', f: 58 * p, f2: 27, glide: 0.18, a: 0.004, d: 0.34, g: 0.95 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 260 * p, f2: 70, sweep: 0.3, a: 0.004, d: 0.30, g: 0.8 });
    v.burst(t + 0.02, { kind: 'pink', ft: 'bandpass', f: 900, q: 0.7, a: 0.01, d: 0.16, g: 0.07 });
    return 0.5;
  } },
  jaw_snap: { vol: 1.3, send: 0.1, dist: 45, fn(v, t, p) {
    v.burst(t, { ft: 'bandpass', f: 1150 * p, q: 1.2, a: 0.001, d: 0.045, g: 0.8 });
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 420 * p, a: 0.001, d: 0.09, g: 0.7 });
    return 0.2;
  } },
  wing_beat: { send: 0.1, dist: 55, fn(v, t, p) {
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 260 * p, f2: 620 * p, sweep: 0.16, q: 0.7, a: 0.06, d: 0.2, g: 0.5 });
    return 0.35;
  } },
  whistle: { vol: 1.5, send: 0.35, dist: 60, fn(v, t, p) {
    v.tone(t, { type: 'sine', f: 1500 * p, f2: 2350 * p, glide: 0.16, a: 0.02, h: 0.08, d: 0.12, g: 0.16 });
    v.tone(t + 0.24, { type: 'sine', f: 2300 * p, f2: 1750 * p, glide: 0.2, a: 0.02, h: 0.06, d: 0.2, g: 0.15 });
    v.burst(t, { ft: 'highpass', f: 3500, a: 0.03, h: 0.2, d: 0.15, g: 0.015 });
    return 0.7;
  } },
  level_up: { vol: 1.1, send: 0.5, fn(v, t) {
    [392, 523.25, 659.25, 784].forEach((f, i) => { v.tone(t + i * 0.085, { type: 'triangle', f, a: 0.008, h: 0.05, d: 0.6, g: 0.22 }); v.tone(t + i * 0.085, { type: 'sine', f: f * 2, a: 0.008, d: 0.5, g: 0.07 }); });
    return 1.3;
  } },

  // ---------------- fire & engine ----------------
  fire_ignite: { send: 0.2, dist: 20, fn(v, t, p) {
    v.burst(t, { kind: 'brown', ft: 'lowpass', f: 200 * p, f2: 1800 * p, sweep: 0.4, a: 0.05, d: 0.7, g: 0.75 });
    v.burst(t, { kind: 'pink', ft: 'bandpass', f: 600, f2: 2000, sweep: 0.3, q: 0.7, a: 0.06, d: 0.5, g: 0.2 });
    for (let i = 0; i < 7; i++) v.burst(t + rand(0.1, 1.0), { ft: 'highpass', f: rand(2000, 5000), a: 0.0005, d: rand(0.005, 0.02), g: rand(0.15, 0.4) });
    return 1.2;
  } },
  stall_horn: { send: 0.04, dist: 12, fn(v, t, p) {
    v.tone(t, { type: 'square', f: 590 * p, a: 0.004, h: 0.2, d: 0.03, g: 0.1, ft: 'lowpass', ff: 2200 });
    v.tone(t, { type: 'square', f: 884 * p, a: 0.004, h: 0.2, d: 0.03, g: 0.05, ft: 'lowpass', ff: 2600 });
  } },
  cutting_torch: { send: 0.25, dist: 40, fn(v, t, p) {
    v.burst(t, { kind: 'white', ft: 'highpass', f: 2600 * p, a: 0.01, h: 0.14, d: 0.12, g: 0.16 });
    v.burst(t, { kind: 'brown', ft: 'bandpass', f: 420 * p, q: 0.8, a: 0.01, h: 0.12, d: 0.1, g: 0.3 });
    for (let i = 0; i < 3; i++) v.burst(t + rand(0, 0.2), { kind: 'white', ft: 'bandpass', f: rand(3000, 6000), q: 3, a: 0.001, d: 0.02, g: 0.35 });
  } },
  engine_start: { send: 0.2, dist: 150, fn(v, t, p) {
    // starter whine
    v.tone(t, { type: 'sawtooth', f: 115 * p, f2: 170 * p, glide: 1.6, ft: 'lowpass', ff: 1300, a: 0.15, h: 1.3, d: 0.3, g: 0.12 });
    // cranking compressions, accelerating
    let tt = t + 0.1, gap = 0.34;
    while (tt < t + 1.75) {
      v.burst(tt, { kind: 'brown', ft: 'lowpass', f: 320, a: 0.01, d: 0.12, g: 0.55 });
      v.tone(tt, { f: 72 * p, f2: 55, a: 0.005, d: 0.1, g: 0.3 });
      tt += gap; gap = Math.max(0.13, gap * 0.86);
    }
    // catch: irregular pops
    let pt = t + 1.8;
    for (let i = 0; i < 9; i++) {
      v.burst(pt, { ft: 'bandpass', f: rand(700, 1200), q: 0.9, a: 0.001, d: 0.06, g: rand(0.35, 0.55) });
      v.tone(pt, { f: 95 * p, f2: 58, a: 0.002, d: 0.09, g: 0.35 });
      pt += rand(0.035, 0.09);
    }
    // rev up and settle to idle
    const c = t + 2.1, end = t + 4.3;
    const o = v.osc('sawtooth', 40 * p), sub = v.osc('square', 20 * p);
    o.frequency.setValueAtTime(40 * p, c); o.frequency.exponentialRampToValueAtTime(150 * p, c + 0.6); o.frequency.exponentialRampToValueAtTime(62 * p, c + 1.7);
    sub.frequency.setValueAtTime(20 * p, c); sub.frequency.exponentialRampToValueAtTime(75 * p, c + 0.6); sub.frequency.exponentialRampToValueAtTime(31 * p, c + 1.7);
    const am = v.gain(0.6), lfo = v.osc('sine', 13), lg = v.gain(0.35);
    lfo.frequency.setValueAtTime(13, c); lfo.frequency.exponentialRampToValueAtTime(33, c + 0.6); lfo.frequency.exponentialRampToValueAtTime(14, c + 1.7);
    lfo.connect(lg); lg.connect(am.gain);
    const sh = v.shaper(3), lp = v.filter('lowpass', 900, 1.2), g = v.gain(0);
    g.gain.setValueAtTime(0.0001, c); g.gain.linearRampToValueAtTime(0.4, c + 0.15); g.gain.setValueAtTime(0.4, end - 0.6); g.gain.linearRampToValueAtTime(0.0001, end);
    const og = v.gain(0.4), sg = v.gain(0.25);
    o.connect(og); sub.connect(sg); og.connect(sh); sg.connect(sh); sh.connect(lp); lp.connect(am); am.connect(g); g.connect(v.input);
    v.start(o, c, end + 0.05); v.start(sub, c, end + 0.05); v.start(lfo, c, end + 0.05);
    v.burst(c, { kind: 'brown', ft: 'lowpass', f: 300, a: 0.1, h: 1.2, d: 0.8, g: 0.3 });
    return end - t + 0.1;
  } },
  engine_sputter: { send: 0.2, dist: 150, fn(v, t, p) {
    let tt = t;
    for (let i = 0; i < 9; i++) {
      v.burst(tt, { kind: 'brown', ft: 'lowpass', f: 520, a: 0.002, d: 0.1, g: rand(0.4, 0.65) });
      v.burst(tt, { ft: 'bandpass', f: rand(1200, 1800), q: 1, a: 0.001, d: 0.04, g: rand(0.2, 0.35) });
      tt += rand(0.06, 0.28);
    }
    v.tone(t, { type: 'sawtooth', f: 62 * p, f2: 34 * p, glide: 1.4, ft: 'lowpass', ff: 500, a: 0.02, d: 1.4, g: 0.25 });
    return 1.7;
  } },
};

// =====================================================================
//  LOOPS   build(e, L, params) -> { setParam(k, v), tick(now, until) }
//  L is a Voice: connect sources into L.input; start them with L.start(src, L.t).
// =====================================================================
const LOOPS = {
  engine: { dist: 160, send: 0.12, build(e, L, P) {
    const t = L.t;
    const fire = L.osc('sawtooth', 60), sub = L.osc('square', 30), prop = L.osc('sawtooth', 45);
    const fireG = L.gain(0.3), subG = L.gain(0.2), sh = L.shaper(3), lp = L.filter('lowpass', 900, 1.3);
    const am = L.gain(0.6), amL = L.osc('sine', 12), amD = L.gain(0.35);
    amL.connect(amD); amD.connect(am.gain);
    fire.connect(fireG); sub.connect(subG); fireG.connect(sh); subG.connect(sh); sh.connect(lp); lp.connect(am);
    const ex = L.noiseSrc('brown'), exLp = L.filter('lowpass', 260, 0.7), exG = L.gain(0.3);
    ex.connect(exLp); exLp.connect(exG); exG.connect(am);
    const master = L.gain(0.7); am.connect(master); master.connect(L.input);
    const pbp = L.filter('bandpass', 150, 0.9), propG = L.gain(0.1);
    prop.connect(pbp); pbp.connect(propG); propG.connect(L.input);
    const air = L.noiseSrc('white'), airBp = L.filter('bandpass', 900, 0.5), airG = L.gain(0);
    air.connect(airBp); airBp.connect(airG); airG.connect(L.input);
    for (const s of [fire, sub, prop, amL, ex, air]) L.start(s, t);
    let rpm = clamp(num(P.rpm, 0.3), 0, 1), thr = clamp(num(P.throttle, 0.3), 0, 1);
    const apply = (tc) => {
      const now = e.ctx.currentTime;
      const rs = 11 + rpm * 35;                // crank revs/second
      fire.frequency.setTargetAtTime(rs * 4.5, now, tc);  // 9-cyl radial firing rate
      sub.frequency.setTargetAtTime(rs * 2.25, now, tc);
      amL.frequency.setTargetAtTime(rs, now, tc);
      prop.frequency.setTargetAtTime(rs * 3, now, tc);    // 3-blade pass
      pbp.frequency.setTargetAtTime(rs * 9, now, tc);
      amD.gain.setTargetAtTime(0.4 * (1 - rpm * 0.7), now, tc);
      lp.frequency.setTargetAtTime(300 + thr * 1500 + rpm * 700, now, tc);
      exG.gain.setTargetAtTime(0.2 + thr * 0.5, now, tc);
      propG.gain.setTargetAtTime(0.06 + rpm * 0.22, now, tc);
      airBp.frequency.setTargetAtTime(600 + rpm * 1300, now, tc);
      airG.gain.setTargetAtTime(rpm * rpm * 0.3, now, tc);
      master.gain.setTargetAtTime(0.55 + thr * 0.35, now, tc);
    };
    apply(0.01);
    let nextJit = t;
    return {
      setParam(k, v) {
        if (k === 'rpm') rpm = clamp(num(v, rpm), 0, 1);
        else if (k === 'throttle') thr = clamp(num(v, thr), 0, 1);
        else return;
        apply(0.25);
      },
      tick(now, until) {
        while (nextJit < until) {
          fire.detune.setTargetAtTime((L.cents || 0) + rand(-18, 18) * (1.2 - rpm), nextJit, 0.05);
          nextJit += rand(0.12, 0.25);
        }
      },
    };
  } },
  // the smugglers' boat: twin V6 four-stroke outboards (three firings a revolution), the prop and exhaust
  // bubbling under the cowls, water rushing past and the hull slapping across the chop
  outboard: { dist: 160, send: 0.1, build(e, L, P) {
    const t = L.t;
    const fire = L.osc('sawtooth', 90), fire2 = L.osc('sawtooth', 91.3), sh = L.shaper(2.5), lp = L.filter('lowpass', 700, 1.1);
    const fg = L.gain(0.22), fg2 = L.gain(0.18);
    fire.connect(fg); fire2.connect(fg2); fg.connect(sh); fg2.connect(sh); sh.connect(lp);
    const am = L.gain(0.7), amL = L.osc('sine', 30), amD = L.gain(0.25);
    amL.connect(amD); amD.connect(am.gain); lp.connect(am);
    const whine = L.osc('triangle', 900), wbp = L.filter('bandpass', 900, 6), wg = L.gain(0.03);
    whine.connect(wbp); wbp.connect(wg); wg.connect(L.input);
    const bub = L.noiseSrc('brown'), blp = L.filter('lowpass', 320, 0.8), bg = L.gain(0.35);
    bub.connect(blp); blp.connect(bg); bg.connect(L.input);
    const rush = L.noiseSrc('pink', 1, true), rbp = L.filter('bandpass', 1100, 0.5), rg = L.gain(0.12);
    rush.connect(rbp); rbp.connect(rg); rg.connect(L.input);
    const master = L.gain(0.6); am.connect(master); master.connect(L.input);
    for (const s of [fire, fire2, amL, whine, bub, rush]) L.start(s, t);
    let thr = clamp(num(P.throttle, 0.6), 0, 1);
    const apply = (tc) => {
      const now = e.ctx.currentTime, rps = 13 + thr * 72;   // 800..5100 rpm
      fire.frequency.setTargetAtTime(rps * 3, now, tc); fire2.frequency.setTargetAtTime(rps * 3 * 1.013, now, tc);
      amL.frequency.setTargetAtTime(rps * 0.5, now, tc);
      whine.frequency.setTargetAtTime(rps * 14, now, tc); wbp.frequency.setTargetAtTime(rps * 14, now, tc);
      lp.frequency.setTargetAtTime(400 + thr * 1600, now, tc);
      wg.gain.setTargetAtTime(0.01 + thr * 0.04, now, tc);
      rg.gain.setTargetAtTime(0.04 + thr * 0.2, now, tc);
      master.gain.setTargetAtTime(0.4 + thr * 0.4, now, tc);
    };
    apply(0.01);
    let nextSlap = t + rand(0.3, 1);
    return {
      setParam(k, v) { if (k === 'throttle') { thr = clamp(num(v, thr), 0, 1); apply(0.6); } },
      tick(now, until) {
        while (nextSlap < until) {
          const v = new Voice(e, L.input, nextSlap);
          v.burst(nextSlap, { kind: 'pink', ft: 'lowpass', f: rand(500, 900), a: 0.005, d: rand(0.12, 0.25), g: 0.25 * thr + 0.04 });
          v.tone(nextSlap, { f: rand(70, 110), f2: 45, glide: 0.15, a: 0.004, d: 0.18, g: 0.25 * thr });
          nextSlap += rand(0.35, 1.1) / (0.5 + thr);
        }
      },
    };
  } },
  campfire: { dist: 14, send: 0.1, build(e, L) {
    const n = L.noiseSrc('brown'), lp = L.filter('lowpass', 420, 0.6), g = L.gain(0.32);
    const fl = L.osc('sine', 0.7), flg = L.gain(0.12); fl.connect(flg); flg.connect(g.gain);
    n.connect(lp); lp.connect(g); g.connect(L.input);
    const h = L.noiseSrc('pink'), hb = L.filter('bandpass', 1300, 0.5), hg = L.gain(0.05);
    h.connect(hb); hb.connect(hg); hg.connect(L.input);
    L.start(n, L.t); L.start(fl, L.t); L.start(h, L.t);
    let next = L.t;
    return { tick(now, until) {
      while (next < until) {
        const v = new Voice(e, L.input, next), big = chance(0.08);
        v.burst(next, { ft: 'highpass', f: rand(1800, 5000), a: 0.0004, d: big ? 0.05 : rand(0.004, 0.02), g: big ? 0.6 : rand(0.12, 0.4), pan: rand(-0.3, 0.3) });
        next += -Math.log(1 - Math.random()) / 7;
      }
    } };
  } },
  torch: { dist: 9, send: 0.08, build(e, L) {
    const n = L.noiseSrc('brown'), lp = L.filter('lowpass', 650, 0.6), g = L.gain(0.3);
    const tr = L.osc('sine', 7), tg = L.gain(0.12); tr.connect(tg); tg.connect(g.gain);
    n.connect(lp); lp.connect(g); g.connect(L.input);
    const h = L.noiseSrc('white'), hb = L.filter('bandpass', 2400, 0.6), hg = L.gain(0.03);
    h.connect(hb); hb.connect(hg); hg.connect(L.input);
    L.start(n, L.t); L.start(tr, L.t); L.start(h, L.t);
    let next = L.t;
    return { tick(now, until) {
      while (next < until) {
        const v = new Voice(e, L.input, next);
        v.burst(next, { ft: 'highpass', f: rand(2500, 5500), a: 0.0004, d: rand(0.004, 0.015), g: rand(0.08, 0.25) });
        next += -Math.log(1 - Math.random()) / 3.5;
      }
    } };
  } },
  // the rod's tin-can spool: a ratchet clicking as you wind, and the drag buzzing as a fish takes line
  reel: { dist: 6, send: 0.03, build(e, L, P) {
    let speed = clamp(num(P.speed, 0), 0, 1), drag = 0;
    const wh = L.osc('triangle', 1700), wbp = L.filter('bandpass', 1700, 8), wg = L.gain(0);
    wh.connect(wbp); wbp.connect(wg); wg.connect(L.input);
    const hiss = L.noiseSrc('white'), hbp = L.filter('bandpass', 3200, 1.2), hg = L.gain(0);
    hiss.connect(hbp); hbp.connect(hg); hg.connect(L.input);
    L.start(wh, L.t); L.start(hiss, L.t);
    let next = L.t;
    const apply = () => {
      const now = e.ctx.currentTime;
      wg.gain.setTargetAtTime(drag * 0.14, now, 0.05);
      hg.gain.setTargetAtTime(drag * 0.16 + speed * 0.02, now, 0.05);
      wh.frequency.setTargetAtTime(1400 + drag * 900, now, 0.1);
    };
    return {
      setParam(k, v) {
        if (k === 'speed') speed = clamp(num(v, speed), 0, 1);
        else if (k === 'drag') drag = clamp(num(v, drag), 0, 1);
        else return;
        apply();
      },
      tick(now, until) {
        const rate = drag > 0.05 ? 14 + drag * 16 : speed > 0.05 ? 9 * speed : 0;
        if (rate <= 0) { next = until; return; }
        if (next < now) next = now;
        while (next < until) {
          const v = new Voice(e, L.input, next);
          v.burst(next, { ft: 'bandpass', f: rand(2600, 3400), q: 5, a: 0.0004, d: 0.009, g: drag > 0.05 ? 1.1 : 0.75 });
          next += (1 / rate) * rand(0.85, 1.15);
        }
      },
    };
  } },
  waterfall: { bus: 'amb', dist: 70, send: 0.15, build(e, L) {
    const a = L.noiseSrc('pink', 1, true), alp = L.filter('lowpass', 2600, 0.5), ag = L.gain(0.5);
    const b = L.noiseSrc('white', 1, true), bbp = L.filter('bandpass', 1200, 0.3), bg = L.gain(0.22);
    const c = L.noiseSrc('brown', 1, true), clp = L.filter('lowpass', 150, 0.5), cg = L.gain(0.5);
    const lfo = L.osc('sine', 0.13), lg = L.gain(250); lfo.connect(lg); lg.connect(bbp.frequency);
    a.connect(alp); alp.connect(ag); ag.connect(L.input);
    b.connect(bbp); bbp.connect(bg); bg.connect(L.input);
    c.connect(clp); clp.connect(cg); cg.connect(L.input);
    for (const s of [a, b, c, lfo]) L.start(s, L.t);
    return {};
  } },
  lava: { bus: 'amb', dist: 45, send: 0.2, build(e, L) {
    const n = L.noiseSrc('brown', 1, true), lp = L.filter('lowpass', 120, 0.6), g = L.gain(0.6);
    const s = L.noiseSrc('pink'), hp = L.filter('highpass', 3200, 0.5), sg = L.gain(0.04);
    n.connect(lp); lp.connect(g); g.connect(L.input);
    s.connect(hp); hp.connect(sg); sg.connect(L.input);
    L.start(n, L.t); L.start(s, L.t);
    let next = L.t, nextHiss = L.t + 1;
    return { tick(now, until) {
      while (next < until) {
        const v = new Voice(e, L.input, next), f = rand(45, 90);
        v.tone(next, { f, f2: f * rand(1.8, 2.8), glide: rand(0.1, 0.25), a: 0.01, d: rand(0.15, 0.3), g: rand(0.15, 0.35), pan: rand(-0.5, 0.5) });
        next += -Math.log(1 - Math.random()) / 1.6;
      }
      while (nextHiss < until) {
        const v = new Voice(e, L.input, nextHiss);
        v.burst(nextHiss, { ft: 'highpass', f: 4000, a: 0.2, d: rand(0.5, 1.2), g: rand(0.05, 0.12) });
        nextHiss += rand(2, 6);
      }
    } };
  } },
  generator: { dist: 35, send: 0.1, build(e, L) {
    const o = L.osc('square', 29), lp = L.filter('lowpass', 380, 1), og = L.gain(0.28);
    const am = L.gain(0.7), al = L.osc('sine', 14.5), ag = L.gain(0.25); al.connect(ag); ag.connect(am.gain);
    o.connect(lp); lp.connect(og); og.connect(am); am.connect(L.input);
    const w = L.osc('sawtooth', 116), wb = L.filter('bandpass', 1160, 6), wg = L.gain(0.05);
    w.connect(wb); wb.connect(wg); wg.connect(L.input);
    const n = L.noiseSrc('brown'), nl = L.filter('lowpass', 300), ng = L.gain(0.15);
    n.connect(nl); nl.connect(ng); ng.connect(am);
    const r = L.noiseSrc('white'), rb = L.filter('bandpass', 2500, 2), rg = L.gain(0.03), rl = L.osc('square', 29), rlg = L.gain(0.03);
    rl.connect(rlg); rlg.connect(rg.gain); r.connect(rb); rb.connect(rg); rg.connect(L.input);
    for (const s of [o, al, w, n, r, rl]) L.start(s, L.t);
    let next = L.t;
    return { tick(now, until) { while (next < until) { o.detune.setTargetAtTime((L.cents || 0) + rand(-25, 25), next, 0.1); next += rand(0.3, 0.8); } } };
  } },
  rain_on_metal: { dist: 16, send: 0.12, build(e, L, P) {
    const n = L.noiseSrc('white', 1, true), hp = L.filter('highpass', 3000), g = L.gain(0.1);
    n.connect(hp); hp.connect(g); g.connect(L.input); L.start(n, L.t);
    let intensity = clamp(num(P.intensity, 1), 0, 1), next = L.t;
    return {
      setParam(k, v) { if (k === 'intensity') { intensity = clamp(num(v, 1), 0, 1); g.gain.setTargetAtTime(0.1 * intensity, e.ctx.currentTime, 0.3); } },
      tick(now, until) {
        while (next < until) {
          if (intensity > 0.01) {
            const v = new Voice(e, L.input, next), f = rand(1800, 4600);
            v.tone(next, { f, a: 0.0005, d: rand(0.03, 0.08), g: rand(0.04, 0.13), pan: rand(-0.8, 0.8) });
            v.tone(next, { f: f * 2.71, a: 0.0005, d: 0.025, g: 0.03 });
          }
          next += -Math.log(1 - Math.random()) / (4 + 24 * intensity);
        }
      },
    };
  } },
  wind_cockpit: { dist: 6, send: 0.05, build(e, L, P) {
    const n = L.noiseSrc('white', 1, true), bp = L.filter('bandpass', 700, 0.7), g = L.gain(0.35);
    const b = L.noiseSrc('brown', 1, true), lp = L.filter('lowpass', 200), bg = L.gain(0.4);
    const w = L.noiseSrc('white'), wb = L.filter('bandpass', 1600, 15), wg = L.gain(0.12);
    n.connect(bp); bp.connect(g); g.connect(L.input);
    b.connect(lp); lp.connect(bg); bg.connect(L.input);
    w.connect(wb); wb.connect(wg); wg.connect(L.input);
    L.start(n, L.t); L.start(b, L.t); L.start(w, L.t);
    let speed = clamp(num(P.speed ?? P.intensity, 0.5), 0, 1), next = L.t;
    const apply = (tc) => {
      const now = e.ctx.currentTime;
      bp.frequency.setTargetAtTime(400 + speed * 1100, now, tc);
      g.gain.setTargetAtTime(0.1 + speed * 0.45, now, tc);
      bg.gain.setTargetAtTime(0.2 + speed * 0.4, now, tc);
      wb.frequency.setTargetAtTime(1100 + speed * 1400, now, tc);
      wg.gain.setTargetAtTime(speed * 0.14, now, tc);
    };
    apply(0.01);
    return {
      setParam(k, v) { if (k === 'speed' || k === 'intensity' || k === 'rpm') { speed = clamp(num(v, speed), 0, 1); apply(0.3); } },
      tick(now, until) { while (next < until) { bp.Q.setTargetAtTime(rand(0.5, 1.2), next, 0.4); next += rand(0.5, 1.5); } },
    };
  } },
};

// =====================================================================
//  AMBIENCE LAYERS   build(e, L), tick(e, L, now, until)
//  L.input is the layer master gain (follows the smoothed target level).
// =====================================================================
function ambEvent(e, L, t, send = 0) {
  const v = new Voice(e, L.input, t);
  if (send > 0) { const s = v.gain(send * (L.level || 0) * (LAYERS[L.name]?.base || 1)); v.input.connect(s); s.connect(e.ambWet); }
  return v;
}

function birdCall(e, L, t, vol) {
  const v = ambEvent(e, L, t, 0.4), pn = v.pan(rand(-0.9, 0.9));
  pn.connect(v.input);
  const notes = 2 + ((Math.random() * 5) | 0), base = rand(1800, 4200), style = (Math.random() * 3) | 0;
  let tt = t;
  for (let i = 0; i < notes; i++) {
    const d = rand(0.05, 0.14), f = base * rand(0.85, 1.2);
    const car = v.osc('sine', f), mod = v.osc('sine', f * rand(0.4, 1.6)), mg = v.gain(f * rand(0.05, 0.3));
    mod.connect(mg); mg.connect(car.frequency);
    car.frequency.setValueAtTime(style === 0 ? f : f * 1.3, tt);
    car.frequency.exponentialRampToValueAtTime(style === 0 ? f * 1.35 : style === 1 ? f * 0.7 : f * 1.1, tt + d);
    const g = v.gain(0); v.env(g.gain, tt, 0.008, d, vol * rand(0.5, 1));
    car.connect(g); g.connect(pn);
    v.start(car, tt, tt + d + 0.05); v.start(mod, tt, tt + d + 0.05);
    tt += d + rand(0.02, 0.12);
  }
}

// collared kingfisher: a loud, harsh "kek-kek-kek-kek" from the mangroves
function kingfisher(e, L, t) {
  const v = ambEvent(e, L, t, 0.4), pn = v.pan(rand(-0.9, 0.9));
  pn.connect(v.input);
  const n = 3 + ((Math.random() * 5) | 0), f = rand(2100, 2600);
  for (let i = 0; i < n; i++) v.tone(t + i * rand(0.14, 0.18), { type: 'square', f: f * (1 - i * 0.01), f2: f * 0.8, glide: 0.06, ft: 'bandpass', ff: 3000, q: 1.5, a: 0.004, d: 0.07, g: 0.06, dest: pn });
}

// snapping shrimp: a sparse crackle of clicks baked into a looping stereo buffer
function shrimpBuffer(ctx) {
  const sr = ctx.sampleRate, len = sr * 3, buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let i = 0;
    while (i < len) {
      i += Math.max(1, Math.floor((-Math.log(1 - Math.random()) * sr) / 45));
      const a = Math.random() ** 2 * 0.9, dec = 4 + Math.random() * 18;
      for (let k = 0; k < 50 && i + k < len; k++) d[i + k] += a * Math.exp(-k / dec) * (Math.random() * 2 - 1);
    }
  }
  return buf;
}

const LAYERS = {
  // under the mangroves: snapping shrimp in the mud, water lapping among the roots, kingfishers by day,
  // crickets and the night heron's "kwok" after dark, and the odd mosquito at your ear
  mangrove: { base: 0.5, build(e, L) {
    const lap = L.noiseSrc('brown', 1, true), llp = L.filter('lowpass', 380, 0.6), lg = L.gain(0.22);
    lap.connect(llp); llp.connect(lg); lg.connect(L.input);
    const sh = e.ctx.createBufferSource();
    sh.buffer = shrimpBuffer(e.ctx); sh.loop = true; sh._base = 1;
    L.nodes.push(sh); L.bufs.push(sh);
    const shp = L.filter('highpass', 2200, 0.7); L.shrimpG = L.gain(0.5);
    sh.connect(shp); shp.connect(L.shrimpG); L.shrimpG.connect(L.input);
    L.start(lap, L.t); L.start(sh, L.t);
    L.nextLap = L.t + rand(0.5, 2); L.nextBird = L.t + rand(2, 6); L.nextInsect = L.t + rand(1, 4); L.nextHum = L.t + rand(20, 50);
  }, tick(e, L, now, until) {
    const night = clamp(e._amb.night || 0, 0, 1);
    L.shrimpG.gain.setTargetAtTime(0.4 + night * 0.25, now, 2);
    while (L.nextLap < until) {
      const t = L.nextLap, v = ambEvent(e, L, t, 0.2);
      if (chance(0.6)) { const f = rand(500, 1100); v.tone(t, { f, f2: f * rand(1.6, 2.4), glide: 0.04, a: 0.002, d: 0.06, g: rand(0.05, 0.13), pan: rand(-0.9, 0.9) }); }
      else v.burst(t, { kind: 'pink', ft: 'bandpass', f: rand(350, 700), q: 0.9, a: rand(0.05, 0.12), d: rand(0.2, 0.4), g: rand(0.12, 0.24), pan: rand(-0.8, 0.8) });
      L.nextLap += rand(0.25, 1.6);
    }
    while (L.nextBird < until) {
      const t = L.nextBird;
      if (night < 0.6) { if (chance(0.45)) kingfisher(e, L, t); else birdCall(e, L, t, 0.08); }
      else if (chance(0.35)) {
        const v = ambEvent(e, L, t, 0.4), f = rand(320, 420);
        v.tone(t, { type: 'sawtooth', f, f2: f * 0.7, glide: 0.15, ft: 'bandpass', ff: 900, q: 1.5, a: 0.008, d: 0.16, g: 0.11, pan: rand(-0.9, 0.9) });
      }
      L.nextBird += rand(4, 12);
    }
    while (L.nextInsect < until) {
      const t = L.nextInsect;
      if (night > 0.3) {
        const v = ambEvent(e, L, t, 0.15), f = rand(5200, 6800), n = 4 + ((Math.random() * 10) | 0), pn = v.pan(rand(-0.9, 0.9));
        pn.connect(v.input);
        for (let i = 0; i < n; i++) v.tone(t + i * 0.045, { f, a: 0.002, d: 0.025, g: 0.035 * night, dest: pn });
      }
      L.nextInsect += rand(0.3, 1.5);
    }
    while (L.nextHum < until) {
      const t = L.nextHum, v = ambEvent(e, L, t), f = rand(480, 620), d = rand(1.2, 2.6);
      v.tone(t, { type: 'sawtooth', f, f2: f * rand(0.9, 1.1), glide: d, ft: 'bandpass', ff: f * 2, q: 4, a: d * 0.45, d: d * 0.55, g: 0.02, vib: [rand(5, 9), 12], pan: rand(-1, 1) });
      L.nextHum += rand(25, 70);
    }
  } },
  ocean: { base: 0.55, build(e, L) {
    const wash = L.noiseSrc('pink', 1, true), wl = L.filter('lowpass', 430, 0.3); L.washG = L.gain(0.2);
    wash.connect(wl); wl.connect(L.washG); L.washG.connect(L.input);
    const body = L.noiseSrc('brown', 1, true), bl = L.filter('lowpass', 160, 0.5), bg = L.gain(0.5);
    body.connect(bl); bl.connect(bg); bg.connect(L.input);
    const hiss = L.noiseSrc('white', 1, true), hb = L.filter('bandpass', 2200, 0.35); L.hissG = L.gain(0.03);
    hiss.connect(hb); hb.connect(L.hissG); L.hissG.connect(L.input);
    for (const s of [wash, body, hiss]) L.start(s, L.t);
    L.nextWave = L.t;
  }, tick(e, L, now, until) {
    while (L.nextWave < until) {
      const t = L.nextWave, amp = rand(0.45, 1), rise = rand(1.8, 3), fall = rand(2.5, 4.5);
      L.washG.gain.setTargetAtTime(0.25 + 0.75 * amp, t, rise / 3);
      L.washG.gain.setTargetAtTime(0.2, t + rise, fall / 3);
      L.hissG.gain.setTargetAtTime(0.35 * amp, t + rise * 0.85, 0.4);
      L.hissG.gain.setTargetAtTime(0.03, t + rise + 0.6, fall / 3);
      if (L.level > 0.35 && chance(0.2)) e._play(SOUNDS.wave_crash, { volume: 0.45 * amp * L.level, bus: 'amb', when: t + rise * 0.75 });
      L.nextWave = t + rise + fall * rand(0.6, 1);
    }
  } },
  wind: { base: 0.42, build(e, L) {
    const n = L.noiseSrc('white', 1, true); L.bp = L.filter('bandpass', 500, 0.8); L.gust = L.gain(0.5);
    n.connect(L.bp); L.bp.connect(L.gust); L.gust.connect(L.input);
    const b = L.noiseSrc('brown', 1, true), bl = L.filter('lowpass', 220), bg = L.gain(0.5);
    b.connect(bl); bl.connect(bg); bg.connect(L.input);
    const h = L.noiseSrc('white'); L.howl = L.filter('bandpass', 900, 9); L.howlG = L.gain(0);
    h.connect(L.howl); L.howl.connect(L.howlG); L.howlG.connect(L.input);
    for (const s of [n, b, h]) L.start(s, L.t);
    L.next = L.t;
  }, tick(e, L, now, until) {
    while (L.next < until) {
      const t = L.next, f = rand(350, 1100), g = rand(0.35, 1);
      L.bp.frequency.setTargetAtTime(f, t, rand(0.6, 1.5));
      L.gust.gain.setTargetAtTime(g, t, rand(0.5, 1.5));
      L.howl.frequency.setTargetAtTime(f * 1.6, t, 1);
      L.howlG.gain.setTargetAtTime(g > 0.75 ? 0.14 * g : 0, t, 1);
      L.next = t + rand(1.5, 4.5);
    }
  } },
  rain: { base: 0.45, build(e, L) {
    const n = L.noiseSrc('white', 1, true), hp = L.filter('highpass', 1100), lp = L.filter('lowpass', 8000), g = L.gain(0.45);
    n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(L.input);
    const p = L.noiseSrc('pink', 1, true), bp = L.filter('bandpass', 380, 0.6), pg = L.gain(0.4);
    p.connect(bp); bp.connect(pg); pg.connect(L.input);
    L.start(n, L.t); L.start(p, L.t);
    L.next = L.t;
  }, tick(e, L, now, until) {
    while (L.next < until) {
      const t = L.next, v = ambEvent(e, L, t);
      v.burst(t, { ft: 'bandpass', f: rand(2500, 6000), q: 2, a: 0.0004, d: rand(0.01, 0.03), g: rand(0.08, 0.25), pan: rand(-1, 1) });
      L.next = t - Math.log(1 - Math.random()) / (3 + 14 * L.level);
    }
  } },
  storm: { base: 0.6, build(e, L) {
    const n = L.noiseSrc('brown', 1, true), lp = L.filter('lowpass', 110), g = L.gain(0.7);
    n.connect(lp); lp.connect(g); g.connect(L.input);
    const w = L.noiseSrc('white', 1, true); L.bp = L.filter('bandpass', 300, 0.5); L.gust = L.gain(0.25);
    w.connect(L.bp); L.bp.connect(L.gust); L.gust.connect(L.input);
    L.start(n, L.t); L.start(w, L.t);
    L.next = L.t; L.nextRumble = L.t + rand(2, 6);
  }, tick(e, L, now, until) {
    while (L.next < until) {
      L.bp.frequency.setTargetAtTime(rand(200, 600), L.next, 1);
      L.gust.gain.setTargetAtTime(rand(0.15, 0.45), L.next, 0.8);
      L.next += rand(1, 3.5);
    }
    while (L.nextRumble < until) {
      if (L.level > 0.05) e._play(SOUNDS.thunder_far, { volume: rand(0.35, 0.8) * L.level, bus: 'amb', when: L.nextRumble });
      L.nextRumble += rand(7, 18) / Math.max(0.3, L.level);
    }
  } },
  jungle: { base: 0.6, build(e, L) {
    const n = L.noiseSrc('white', 1, true), bp = L.filter('bandpass', 5200, 7), tr = L.gain(0.5);
    const lf = L.osc('square', 23), lg = L.gain(0.45); lf.connect(lg); lg.connect(tr.gain);
    const bed = L.gain(0.45); n.connect(bp); bp.connect(tr); tr.connect(bed); bed.connect(L.input);
    const n2 = L.noiseSrc('white', 1, true), bp2 = L.filter('bandpass', 7600, 12), tr2 = L.gain(0.5);
    const lf2 = L.osc('sine', 13), lg2 = L.gain(0.45); lf2.connect(lg2); lg2.connect(tr2.gain);
    const bed2 = L.gain(0.3); n2.connect(bp2); bp2.connect(tr2); tr2.connect(bed2); bed2.connect(L.input);
    for (const s of [n, lf, n2, lf2]) L.start(s, L.t);
    L.nextBird = L.t + rand(0.5, 2); L.nextCicada = L.t + rand(2, 6); L.nextFrog = L.t + rand(1, 3);
  }, tick(e, L, now, until) {
    const night = clamp(e._amb.night || 0, 0, 1);
    while (L.nextBird < until) {
      if (chance(1 - night * 0.85)) birdCall(e, L, L.nextBird, 0.12);
      L.nextBird += rand(1.2, 5);
    }
    while (L.nextCicada < until) {
      const t = L.nextCicada, v = ambEvent(e, L, t, 0.2), pn = v.pan(rand(-0.8, 0.8)); pn.connect(v.input);
      const dur = rand(3, 6), o = v.osc('sine', rand(4100, 4900)), am = v.gain(0), al = v.osc('square', rand(40, 60)), ag = v.gain(0.5);
      const env = v.gain(0), pk = rand(0.04, 0.07) * (0.4 + night * 0.6);
      env.gain.setValueAtTime(0.0001, t); env.gain.linearRampToValueAtTime(pk, t + 1.5);
      env.gain.setValueAtTime(pk, t + dur - 2); env.gain.linearRampToValueAtTime(0.0001, t + dur);
      am.gain.value = 0.5; al.connect(ag); ag.connect(am.gain); o.connect(am); am.connect(env); env.connect(pn);
      v.start(o, t, t + dur + 0.05); v.start(al, t, t + dur + 0.05);
      L.nextCicada += rand(5, 14);
    }
    while (L.nextFrog < until) {
      if (night > 0.25) {
        const t = L.nextFrog, v = ambEvent(e, L, t, 0.15), pn = v.pan(rand(-0.9, 0.9)); pn.connect(v.input);
        if (chance(0.5)) {
          const reps = 2 + ((Math.random() * 3) | 0), f = rand(180, 420);
          for (let i = 0; i < reps; i++) v.tone(t + i * 0.25, { type: 'square', f, f2: f * 0.8, glide: 0.08, ft: 'bandpass', ff: 900, q: 3, a: 0.004, d: 0.08, g: 0.1 * night, dest: pn });
        } else {
          const f = rand(2400, 3100);
          for (let i = 0; i < 3; i++) v.tone(t + i * 0.12, { f, a: 0.003, d: 0.04, g: 0.05 * night, dest: pn });
        }
      }
      L.nextFrog += rand(0.4, 2.2);
    }
  } },
  cave: { base: 0.35, build(e, L) {
    const n = L.noiseSrc('brown', 1, true), lp = L.filter('lowpass', 90), g = L.gain(0.5);
    n.connect(lp); lp.connect(g); g.connect(L.input); L.start(n, L.t);
    L.next = L.t + rand(0.5, 2);
  }, tick(e, L, now, until) {
    while (L.next < until) {
      const t = L.next, v = ambEvent(e, L, t, 0.9), f = rand(800, 1400);
      v.tone(t, { f, f2: f * rand(1.6, 2.2), glide: 0.03, a: 0.001, d: 0.08, g: 0.18, pan: rand(-0.8, 0.8) });
      L.next += rand(0.8, 3);
    }
  } },
  underwater: { base: 0.6, build(e, L) {
    const n = L.noiseSrc('brown', 1, true), lp = L.filter('lowpass', 220), g = L.gain(0.6);
    n.connect(lp); lp.connect(g); g.connect(L.input); L.start(n, L.t);
    L.next = L.t;
  }, tick(e, L, now, until) {
    while (L.next < until) {
      const t = L.next, v = ambEvent(e, L, t), n = 1 + ((Math.random() * 4) | 0);
      for (let i = 0; i < n; i++) { const f = rand(280, 750); v.tone(t + i * rand(0.03, 0.08), { f, f2: f * rand(1.5, 2.1), glide: rand(0.04, 0.1), a: 0.002, d: 0.07, g: rand(0.05, 0.14), pan: rand(-0.6, 0.6) }); }
      L.next += rand(0.3, 1.6);
    }
  } },
};

// =====================================================================
//  MUSIC — instruments
// =====================================================================
function iPiano(e, dest, t, midi, vel = 0.4, dur = 4) {
  const v = new Voice(e, dest, t), f = mtof(midi);
  const len = dur * (midi > 76 ? 0.55 : midi > 64 ? 0.8 : 1);
  const car = v.osc('sine', f), mod = v.osc('sine', f), mg = v.gain(0);
  mg.gain.setValueAtTime(f * (0.8 + 2.2 * vel), t); mg.gain.exponentialRampToValueAtTime(f * 0.12, t + 0.5);
  mod.connect(mg); mg.connect(car.frequency);
  const p2 = v.osc('sine', f * 2.002), p2g = v.gain(0.12); p2.connect(p2g);
  const g = v.gain(0), pk = 0.22 * vel;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(pk, t + 0.004);
  g.gain.exponentialRampToValueAtTime(pk * 0.3, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  car.connect(g); p2g.connect(g); g.connect(v.input);
  v.burst(t, { ft: 'bandpass', f: Math.min(6000, f * 6), q: 1, a: 0.001, d: 0.025, g: 0.025 * vel });
  for (const o of [car, mod, p2]) v.start(o, t, t + len + 0.05);
}
function iPad(e, dest, t, midis, dur, vel = 0.5, cutoff = 900, att = 1.6, rel = 2.5) {
  const v = new Voice(e, dest, t), lp = v.filter('lowpass', cutoff * 0.5, 0.6), g = v.gain(0);
  lp.frequency.setValueAtTime(cutoff * 0.5, t); lp.frequency.linearRampToValueAtTime(cutoff, t + att); lp.frequency.linearRampToValueAtTime(cutoff * 0.6, t + dur + rel);
  const pk = (0.13 * vel) / Math.sqrt(midis.length);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(pk, t + att); g.gain.setValueAtTime(pk, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + rel);
  lp.connect(g); g.connect(v.input);
  for (const m of midis) for (const dt of [-7, 7]) {
    const o = v.osc('sawtooth', mtof(m)); o.detune.value = dt + rand(-3, 3); o.connect(lp); v.start(o, t, t + dur + rel + 0.05);
  }
}
function iMarimba(e, dest, t, midi, vel = 0.5) {
  const v = new Voice(e, dest, t), f = mtof(midi);
  const car = v.osc('sine', f), mod = v.osc('sine', f * 4), mg = v.gain(0);
  mg.gain.setValueAtTime(f * 1.5 * vel, t); mg.gain.exponentialRampToValueAtTime(1, t + 0.1);
  mod.connect(mg); mg.connect(car.frequency);
  const g = v.gain(0); v.env(g.gain, t, 0.002, 0.8, 0.28 * vel);
  car.connect(g); g.connect(v.input);
  v.tone(t, { f: f * 4, a: 0.001, d: 0.05, g: 0.03 * vel });
  v.start(car, t, t + 0.9); v.start(mod, t, t + 0.9);
}
function iBell(e, dest, t, midi, vel = 0.3) {
  const v = new Voice(e, dest, t), f = mtof(midi);
  const car = v.osc('sine', f), mod = v.osc('sine', f * 3.5), mg = v.gain(0);
  mg.gain.setValueAtTime(f * 1.8 * vel, t); mg.gain.exponentialRampToValueAtTime(f * 0.03, t + 1.5);
  mod.connect(mg); mg.connect(car.frequency);
  const g = v.gain(0); v.env(g.gain, t, 0.003, 2.5, 0.12 * vel);
  car.connect(g); g.connect(v.input);
  v.start(car, t, t + 2.6); v.start(mod, t, t + 2.6);
}
function iBass(e, dest, t, midi, dur, vel = 0.5) {
  const v = new Voice(e, dest, t), f = mtof(midi);
  const s = v.osc('sine', f), tr = v.osc('triangle', f * 2), tg = v.gain(0.25), lp = v.filter('lowpass', 420), g = v.gain(0);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22 * vel, t + 0.06); g.gain.setTargetAtTime(0.15 * vel, t + 0.1, 0.5);
  g.gain.setValueAtTime(0.15 * vel, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.8);
  s.connect(lp); tr.connect(tg); tg.connect(lp); lp.connect(g); g.connect(v.input);
  v.start(s, t, t + dur + 0.85); v.start(tr, t, t + dur + 0.85);
}
function iDrone(e, dest, t, midi, dur, vel = 0.5, cut = 300) {
  const v = new Voice(e, dest, t), f = mtof(midi);
  const a = v.osc('sawtooth', f), b = v.osc('sawtooth', f * 1.005), s = v.osc('sine', f / 2);
  const lp = v.filter('lowpass', cut, 1.5), lfo = v.osc('sine', rand(0.06, 0.12)), lg = v.gain(cut * 0.4);
  lfo.connect(lg); lg.connect(lp.frequency);
  const g = v.gain(0);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13 * vel, t + 2); g.gain.setValueAtTime(0.13 * vel, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 3);
  a.connect(lp); b.connect(lp); s.connect(lp); lp.connect(g); g.connect(v.input);
  for (const o of [a, b, s, lfo]) v.start(o, t, t + dur + 3.05);
}
function iPluck(e, dest, t, midi, vel = 0.5, cut = 1800, dec = 0.18) {
  const v = new Voice(e, dest, t), f = mtof(midi);
  const o = v.osc('sawtooth', f), lp = v.filter('lowpass', cut, 4), g = v.gain(0);
  lp.frequency.setValueAtTime(cut, t); lp.frequency.exponentialRampToValueAtTime(Math.max(120, f), t + dec);
  v.env(g.gain, t, 0.003, dec + 0.05, 0.14 * vel);
  o.connect(lp); lp.connect(g); g.connect(v.input);
  v.start(o, t, t + dec + 0.12);
}
function iKick(e, dest, t, vel = 0.7, soft = false) {
  const v = new Voice(e, dest, t);
  v.tone(t, { f: soft ? 90 : 145, f2: 42, glide: 0.11, a: 0.002, d: soft ? 0.35 : 0.42, g: 0.75 * vel });
  if (!soft) v.burst(t, { ft: 'highpass', f: 3000, a: 0.0005, d: 0.012, g: 0.12 * vel });
}
function iSnare(e, dest, t, vel = 0.5) {
  const v = new Voice(e, dest, t);
  v.burst(t, { ft: 'bandpass', f: 1900, q: 0.7, a: 0.001, d: 0.18, g: 0.35 * vel });
  v.tone(t, { type: 'triangle', f: 195, f2: 160, a: 0.001, d: 0.1, g: 0.22 * vel });
}
function iTom(e, dest, t, f, vel = 0.5) {
  const v = new Voice(e, dest, t);
  v.tone(t, { f, f2: f * 0.6, glide: 0.3, a: 0.002, d: 0.35, g: 0.55 * vel });
  v.burst(t, { kind: 'pink', ft: 'lowpass', f: 1200, a: 0.001, d: 0.06, g: 0.2 * vel });
}
function iShaker(e, dest, t, vel = 0.3) {
  const v = new Voice(e, dest, t);
  v.burst(t, { ft: 'highpass', f: 6500, a: 0.004, d: 0.05, g: 0.16 * vel });
}
function iTimpani(e, dest, t, midi, vel = 0.6) {
  const v = new Voice(e, dest, t), f = mtof(midi);
  v.tone(t, { f: f * 1.02, f2: f, glide: 0.2, a: 0.004, d: 1.8, g: 0.5 * vel });
  v.tone(t, { f: f * 1.5, a: 0.004, d: 1.0, g: 0.14 * vel });
  v.tone(t, { f: f * 1.99, a: 0.004, d: 0.6, g: 0.07 * vel });
  v.burst(t, { kind: 'brown', ft: 'lowpass', f: 650, a: 0.002, d: 0.09, g: 0.3 * vel });
}
function iBrass(e, dest, t, midis, dur, vel = 0.6, stab = false) {
  const v = new Voice(e, dest, t), lp = v.filter('lowpass', 250, 1.5), g = v.gain(0);
  const peakT = stab ? t + 0.06 : t + dur * 0.45;
  lp.frequency.setValueAtTime(250, t); lp.frequency.linearRampToValueAtTime(400 + 1400 * vel, peakT); lp.frequency.linearRampToValueAtTime(350, t + dur + 0.2);
  const pk = (0.12 * vel) / Math.sqrt(midis.length), rel = stab ? 0.5 : 1.4;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(pk, stab ? t + 0.04 : t + dur * 0.4);
  if (stab) g.gain.setTargetAtTime(pk * 0.35, t + 0.08, 0.2);
  g.gain.setValueAtTime(stab ? pk * 0.3 : pk, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + rel);
  lp.connect(g); g.connect(v.input);
  const vib = v.osc('sine', 5), vg = v.gain(5); vib.connect(vg);
  for (const m of midis) for (const dt of [-6, 6]) {
    const o = v.osc('sawtooth', mtof(m)); o.detune.value = dt; vg.connect(o.detune); o.connect(lp); v.start(o, t, t + dur + rel + 0.05);
  }
  v.start(vib, t, t + dur + rel + 0.05);
}
function iLead(e, dest, t, midi, dur, vel = 0.5) {
  const v = new Voice(e, dest, t), f = mtof(midi);
  const a = v.osc('triangle', f), b = v.osc('sine', f * 2), bg = v.gain(0.22), g = v.gain(0);
  const vib = v.osc('sine', 5.5), vg = v.gain(0);
  vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(9, t + 0.5);
  vib.connect(vg); vg.connect(a.detune); vg.connect(b.detune);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13 * vel, t + 0.12); g.gain.setValueAtTime(0.13 * vel, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + 0.6);
  a.connect(g); b.connect(bg); bg.connect(g); g.connect(v.input);
  for (const o of [a, b, vib]) v.start(o, t, t + dur + 0.65);
}
function iShimmer(e, dest, t, midi, dur, vel = 0.2) {
  const v = new Voice(e, dest, t), f = mtof(midi), g = v.gain(0);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06 * vel, t + dur * 0.5); g.gain.linearRampToValueAtTime(0, t + dur);
  const a = v.osc('sine', f), b = v.osc('sine', f * 1.006); a.connect(g); b.connect(g); g.connect(v.input);
  v.start(a, t, t + dur + 0.05); v.start(b, t, t + dur + 0.05);
}

// ---------------- harmony tables (MIDI) ----------------
const MENU_A = [
  { bass: 38, pad: [50, 57, 60, 65], tones: [62, 65, 69, 72, 74, 77] }, // Dm7
  { bass: 34, pad: [50, 53, 57, 62], tones: [62, 65, 69, 70, 74, 77] }, // Bbmaj7
  { bass: 41, pad: [48, 53, 57, 64], tones: [60, 64, 65, 69, 72, 76] }, // Fmaj7
  { bass: 36, pad: [48, 52, 55, 62], tones: [60, 62, 64, 67, 72, 76] }, // Cadd9
];
const MENU_B = [
  { bass: 38, pad: [50, 53, 57, 64], tones: [62, 64, 65, 69, 74, 77] }, // Dm9
  { bass: 43, pad: [50, 55, 58, 62], tones: [62, 67, 70, 74, 79] },     // Gm
  { bass: 34, pad: [50, 53, 58, 62], tones: [62, 65, 70, 74, 77] },     // Bb
  { bass: 45, pad: [49, 52, 57, 64], tones: [61, 64, 69, 73, 76] },     // A
];
const EXPLORE = [
  { bass: 38, pad: [54, 57, 61, 64], tones: [62, 64, 66, 69, 71, 74, 76] }, // Dmaj9
  { bass: 43, pad: [55, 59, 62, 66], tones: [62, 66, 67, 71, 74, 79] },     // Gmaj7
  { bass: 47, pad: [54, 57, 62, 66], tones: [62, 66, 69, 71, 74, 78] },     // Bm7
  { bass: 45, pad: [52, 57, 62, 64], tones: [64, 66, 69, 71, 74, 76] },     // Asus
];
const EXPLORE_B = [
  { bass: 43, pad: [55, 59, 62, 66], tones: [62, 66, 67, 71, 74, 79] },     // Gmaj7
  { bass: 38, pad: [54, 57, 62, 64], tones: [62, 64, 66, 69, 74, 76] },     // D/add9
  { bass: 40, pad: [55, 59, 62, 66], tones: [62, 64, 67, 71, 74, 76] },     // Em7
  { bass: 45, pad: [52, 57, 61, 64], tones: [61, 64, 69, 71, 73, 76] },     // A
];
const VICTORY = [
  { bass: 38, pad: [54, 57, 62, 66], tones: [62, 66, 69, 74, 78, 81] }, // D
  { bass: 45, pad: [52, 57, 61, 64], tones: [61, 64, 69, 73, 76, 81] }, // A
  { bass: 47, pad: [54, 59, 62, 66], tones: [62, 66, 71, 74, 78, 83] }, // Bm
  { bass: 43, pad: [55, 59, 62, 67], tones: [62, 67, 71, 74, 79, 83] }, // G
];
const DMAJ = [57, 59, 61, 62, 64, 66, 67, 69, 71, 73, 74, 76, 78, 79, 81, 83, 85, 86];

function nearestTone(m, tones) {
  let best = m, bd = 99;
  for (const tn of tones) for (const o of [-12, 0, 12]) { const c = tn + o, d = Math.abs(c - m); if (d < bd) { bd = d; best = c; } }
  return bd <= 2 ? best : m;
}

// =====================================================================
//  MUSIC — generative states. step(e, st, i, t) runs on every 16th note.
// =====================================================================
const MUSIC = {
  menu: { bpm: 66, send: 0.6, fade: 3,
    init(e, st) {
      st.prog = MENU_A; st.ci = -1;
      const b = new Voice(e, st.out, st.next), n = b.noiseSrc('pink', 1, true), lp = b.filter('lowpass', 480, 0.4), g = b.gain(0.08);
      const lfo = b.osc('sine', 0.09), lg = b.gain(0.05); lfo.connect(lg); lg.connect(g.gain);
      n.connect(lp); lp.connect(g); g.connect(b.input); b.start(n, st.next); b.start(lfo, st.next);
      st.beds.push(b);
    },
    step(e, st, i, t) {
      const pos = i % 16, bar = (i / 16) | 0, beat = 60 / this.bpm, out = st.out;
      if (pos === 0 && bar % 2 === 0) {
        st.ci++;
        if (st.ci >= st.prog.length) { st.ci = 0; st.prog = chance(0.5) ? MENU_A : MENU_B; }
        const c = st.prog[st.ci];
        iPad(e, out, t, c.pad, beat * 8, 0.55, 850, 2.2, 3);
        iPiano(e, out, t, c.bass, 0.55, 6);
        if (chance(0.6)) iPiano(e, out, t + 0.03, c.bass + 12, 0.3, 5);
        st.phrase = chance(0.4);
      }
      const c = st.prog[Math.max(0, st.ci)];
      if (pos % 2 === 0 && pos !== 0 && chance(0.22)) iPiano(e, out, t + rand(0, 0.02), pick(c.tones), rand(0.18, 0.4), 4);
      if (st.phrase && pos === 8) {
        st.phrase = false;
        const tones = c.tones.slice().sort((a, b) => b - a), k = (Math.random() * 2) | 0;
        for (let n = 0; n < 4; n++) iPiano(e, out, t + n * beat * 0.5 + rand(0, 0.015), tones[Math.min(tones.length - 1, k + n)], 0.34 - n * 0.04, 4);
      }
    } },
  explore: { bpm: 80, send: 0.5, fade: 3,
    init(e, st) { st.prog = EXPLORE; st.ci = -1; },
    step(e, st, i, t) {
      const pos = i % 16, bar = (i / 16) | 0, beat = 60 / this.bpm, out = st.out;
      if (pos === 0 && bar % 2 === 0) {
        st.ci++;
        if (st.ci >= st.prog.length) { st.ci = 0; st.prog = chance(0.6) ? EXPLORE : EXPLORE_B; }
        const c = st.prog[st.ci];
        iPad(e, out, t, c.pad, beat * 8, 0.42, 1300, 2.5, 3);
        iBass(e, out, t, c.bass, beat * 7, 0.4);
      }
      const c = st.prog[Math.max(0, st.ci)];
      if (pos % 2 === 0 && chance(pos % 4 === 0 ? 0.3 : 0.17)) {
        iMarimba(e, out, t + rand(0, 0.012), pick(c.tones), rand(0.25, 0.5));
        if (chance(0.25)) iMarimba(e, out, t + beat / 4, pick(c.tones), 0.2);
      }
      if (pos === 0 && chance(0.08)) iBell(e, out, t, pick(c.tones) + 12, 0.18);
    } },
  tension: { bpm: 96, send: 0.45, fade: 3,
    init(e, st) {
      st.pats = [[38, 38, 50, 38, 39, 38, 50, 38], [38, 41, 38, 39, 38, 41, 43, 39], [38, 38, 39, 38, 38, 38, 36, 38]];
      st.pat = st.pats[0];
    },
    step(e, st, i, t) {
      const pos = i % 16, bar = (i / 16) | 0, beat = 60 / this.bpm, out = st.out;
      if (pos === 0 && bar % 4 === 0) {
        iDrone(e, out, t, 26, beat * 16 + 1, 0.6, 220);
        iDrone(e, out, t, 33, beat * 16 + 1, 0.35, 260);
        if (bar % 8 === 0) st.pat = pick(st.pats);
      }
      if (pos % 2 === 0) {
        const k = (i / 2) % 8, cut = 500 + 500 * (0.5 + 0.5 * Math.sin((i / 64) * Math.PI));
        iPluck(e, out, t, st.pat[k], k === 0 ? 0.5 : 0.32, cut, 0.16);
      }
      if (pos === 0 || pos === 8) iKick(e, out, t, 0.35, true);
      if (pos === 0 && chance(0.25)) iShimmer(e, out, t, pick([75, 74, 77, 80]), beat * 6, 0.5);
    } },
  combat: { bpm: 140, send: 0.3, fade: 1.5,
    init(e, st) {
      st.kicks = [[1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0], [1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0]];
      st.kp = st.kicks[0];
      st.bass = [38, 38, 50, 38, 38, 39, 38, 50, 38, 38, 41, 38, 39, 38, 50, 38];
      st.stabs = [[50, 57, 62], [51, 58, 63], [48, 55, 60], [46, 53, 58]]; st.si = 0;
    },
    step(e, st, i, t) {
      const pos = i % 16, bar = (i / 16) | 0, beat = 60 / this.bpm, out = st.out;
      if (pos === 0) {
        if (bar % 4 === 0) st.kp = pick(st.kicks);
        if (bar % 2 === 0) { iBrass(e, out, t, st.stabs[st.si % 4], beat * 3, 0.7, true); st.si++; }
        if (bar % 8 === 0) iTimpani(e, out, t, 38, 0.8);
      }
      if (st.kp[pos]) iKick(e, out, t, 0.8);
      if (pos === 4 || pos === 12) iSnare(e, out, t, 0.55);
      iShaker(e, out, t, pos % 2 === 1 ? 0.35 : 0.18);
      iPluck(e, out, t, st.bass[pos] + (bar % 4 === 3 && pos >= 12 ? 1 : 0), pos % 4 === 0 ? 0.55 : 0.38, 1400, 0.1);
      if (bar % 4 === 3 && pos >= 12 && chance(0.75)) iTom(e, out, t + beat / 8, [180, 150, 120, 95][pos - 12], 0.55);
    } },
  storm: { bpm: 58, send: 0.55, fade: 3,
    init(e, st) { st.prog = [[38, 45, 50, 53], [34, 41, 46, 50], [43, 50, 55, 58], [33, 45, 49, 52]]; st.ci = -1; st.roll = false; },
    step(e, st, i, t) {
      const pos = i % 16, bar = (i / 16) | 0, beat = 60 / this.bpm, out = st.out;
      if (pos === 0 && bar % 2 === 0) {
        st.ci = (st.ci + 1) % st.prog.length;
        iBrass(e, out, t, st.prog[st.ci], beat * 8, 0.8, false);
        iDrone(e, out, t, st.prog[st.ci][0] - 12, beat * 8 + 1, 0.5, 180);
      }
      if (pos === 0) { iTimpani(e, out, t, bar % 2 ? 33 : 38, 0.75); if (bar % 4 === 3) st.roll = chance(0.45); }
      if (pos === 8 && chance(0.3)) iTimpani(e, out, t, 38, 0.45);
      if (bar % 4 === 3 && pos >= 8 && st.roll) iTimpani(e, out, t, 38, 0.2 + (pos - 8) * 0.07);
    } },
  victory: { bpm: 76, send: 0.55, fade: 3,
    init(e, st) { st.ci = -1; st.mel = 10; },
    step(e, st, i, t) {
      const pos = i % 16, bar = (i / 16) | 0, beat = 60 / this.bpm, out = st.out;
      if (pos === 0 && bar % 2 === 0) {
        st.ci = (st.ci + 1) % VICTORY.length;
        const c = VICTORY[st.ci];
        iPad(e, out, t, c.pad, beat * 8, 0.6, 2200, 1.2, 3);
        iBass(e, out, t, c.bass, beat * 7.5, 0.5);
        if (st.ci === 0) iTimpani(e, out, t, 38, 0.6);
      }
      const c = VICTORY[Math.max(0, st.ci)];
      if (pos % 2 === 0 && chance(0.6)) iPiano(e, out, t + rand(0, 0.01), c.tones[((i / 2) | 0) % c.tones.length], 0.22, 3);
      if ((pos === 0 || pos === 8) && chance(0.75)) {
        st.mel = clamp(st.mel + pick([-2, -1, -1, 0, 1, 1, 2]), 3, DMAJ.length - 3);
        let m = DMAJ[st.mel];
        if (pos === 0) m = nearestTone(m, c.tones);
        iLead(e, out, t, m, beat * (pos === 0 ? 2.5 : 1.8), 0.5);
      }
    } },
};

// =====================================================================
//  Buffers & curves
// =====================================================================
function makeNoise(ctx, kind, seconds, channels) {
  const sr = ctx.sampleRate, L = Math.floor(sr * seconds), F = Math.floor(sr * 0.05);
  const buf = ctx.createBuffer(channels, L, sr);
  for (let c = 0; c < channels; c++) {
    const gen = new Float32Array(L + F);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0, peak = 0, mean = 0;
    for (let i = 0; i < L + F; i++) {
      const w = Math.random() * 2 - 1;
      let s;
      if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        s = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
      } else if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02; s = last;
      } else s = w;
      gen[i] = s; mean += s;
    }
    mean /= L + F;
    for (let i = 0; i < L + F; i++) { gen[i] -= mean; peak = Math.max(peak, Math.abs(gen[i])); }
    const k = peak > 0 ? 0.95 / peak : 1;
    const out = buf.getChannelData(c);
    for (let i = 0; i < L; i++) out[i] = gen[i] * k;
    // seamless loop: crossfade the head with the samples that would follow the tail
    for (let i = 0; i < F; i++) { const w = i / F; out[i] = (gen[i] * Math.sqrt(w) + gen[L + i] * Math.sqrt(1 - w)) * k; }
  }
  return buf;
}

function makeImpulse(ctx, seconds, decay, damp) {
  const sr = ctx.sampleRate, L = Math.floor(sr * seconds), pre = Math.floor(sr * 0.012);
  const buf = ctx.createBuffer(2, L, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = pre; i < L; i++) {
      const x = (i - pre) / (L - pre);
      const coef = 1 - Math.min(0.96, 0.1 + damp * x);
      lp += (Math.random() * 2 - 1 - lp) * coef;
      d[i] = lp * Math.pow(1 - x, decay);
    }
    for (let k = 0; k < 10; k++) {
      const pos = pre + Math.floor(sr * rand(0.004, 0.08));
      if (pos < L) d[pos] += rand(-0.7, 0.7) * (1 - k / 12);
    }
  }
  return buf;
}

function distCurve(k) {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i * 2) / (n - 1) - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
  return c;
}

function softClipCurve() {
  const n = 4096, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1, a = Math.abs(x);
    const y = a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27);
    c[i] = Math.sign(x) * y;
  }
  return c;
}

// =====================================================================
//  Loop handle (works before init: materializes once the engine starts)
// =====================================================================
class LoopHandle {
  constructor(eng, name, opts) {
    this.eng = eng; this.name = name;
    this.vol = clamp(num(opts.volume, 1), 0, 4);
    this.pitch = clamp(num(opts.pitch, 1), 0.1, 4);
    this.pos = opts.position ? { x: num(opts.position.x, 0), y: num(opts.position.y, 0), z: num(opts.position.z, 0) } : null;
    this.distance = num(opts.distance, LOOPS[name]?.dist ?? 30);
    this.params = { ...(opts.params || {}) };
    for (const k of ['rpm', 'throttle', 'intensity', 'speed']) if (opts[k] != null) this.params[k] = opts[k];
    this.impl = null; this.stopped = false;
  }
  setVolume(v) {
    this.vol = clamp(num(v, this.vol), 0, 4);
    const L = this.impl; if (!L || L.dead) return;
    try { L.vol.gain.setTargetAtTime(this.vol, this.eng.ctx.currentTime, 0.08); } catch (e) { /* ignore */ }
  }
  setPitch(p) { this.pitch = clamp(num(p, this.pitch), 0.1, 4); if (this.impl) this.eng._loopPitch(this); }
  setPosition(v) {
    if (!v) return;
    if (!this.pos) this.pos = { x: 0, y: 0, z: 0 };
    this.pos.x = num(v.x, this.pos.x); this.pos.y = num(v.y, this.pos.y); this.pos.z = num(v.z, this.pos.z);
    if (this.impl) this.eng._loopPosition(this);
  }
  setParam(k, v) {
    this.params[k] = v;
    try { this.impl?.api?.setParam?.(k, v); } catch (e) { /* ignore */ }
  }
  stop(fadeSec = 0.5) {
    if (this.stopped) return;
    this.stopped = true;
    this.eng._pendingLoops.delete(this);
    this.eng.loops.delete(this);
    if (this.impl) this.impl.kill(Math.max(0.01, num(fadeSec, 0.5)));
  }
}

// =====================================================================
//  ENGINE
// =====================================================================
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this._offline = false;
    this._vol = { master: 0.8, music: 0.55, sfx: 0.9, ambience: 0.8, voice: 1 };
    this._amb = { wind: 0, rain: 0, ocean: 0, jungle: 0, mangrove: 0, storm: 0, cave: 0, underwater: 0, night: 0 };
    this._ambApplied = {};
    this._lpos = { x: 0, y: 0, z: 0 };
    this._lfwd = { x: 0, y: 0, z: -1 };
    this._lup = { x: 0, y: 1, z: 0 };
    this._musicWanted = 'none';
    this._musicCur = null;
    this.musicStates = [];
    this.voices = [];
    this.loops = new Set();
    this._pendingLoops = new Set();
    this.layers = {};
    this._timer = null;
    this._warned = new Set();
    this._userSuspended = false;
    this._initAt = 0;
  }

  // ------------------------------------------------------------- lifecycle
  init(opts = {}) {
    if (this.ctx) {
      if (!this._offline && this.ctx.state === 'suspended' && !this._userSuspended) this.ctx.resume?.().catch(() => {});
      return this.ready;
    }
    try {
      let ctx = opts.context || null;
      if (!ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return false;
        ctx = new AC({ latencyHint: 'interactive' });
      }
      this.ctx = ctx;
      this._offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
      this._initAt = typeof performance !== 'undefined' ? performance.now() : 0;
      this._build(!!opts.bypassClip);
      if (!this._offline) {
        if (ctx.state === 'suspended') ctx.resume?.().catch(() => {});
        this._timer = setInterval(() => this._tick(), TICK_MS);
      }
      this._applyVolumes(0.01);
      this.setListener(this._lpos, this._lfwd, this._lup);
      this._applyAmbience(true);
      for (const h of this._pendingLoops) this._materialize(h);
      this._pendingLoops.clear();
      if (this._musicWanted && this._musicWanted !== 'none') { const m = this._musicWanted; this._musicWanted = 'none'; this.setMusic(m); }
    } catch (e) {
      console.warn('[audio] init failed', e);
      try { this.ctx?.close?.(); } catch (_) { /* ignore */ }
      this.ctx = null;
      return false;
    }
    return this.ready;
  }

  get ready() { return !!this.ctx && (this._offline || this.ctx.state === 'running'); }

  suspend() {
    this._userSuspended = true;
    if (this.ctx && !this._offline) this.ctx.suspend?.().catch(() => {});
  }
  resume() {
    this._userSuspended = false;
    if (this.ctx && !this._offline) this.ctx.resume?.().catch(() => {});
  }

  _build(bypassClip) {
    const ctx = this.ctx, G = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    // noise & IRs
    this._buffers = {};
    for (const k of ['white', 'pink', 'brown']) {
      this._buffers[k] = makeNoise(ctx, k, 3, 1);
      this._buffers[k + '2'] = makeNoise(ctx, k, 4, 2);
    }
    this._curves = new Map();
    // master
    this.master = G(this._vol.master);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16; this.comp.knee.value = 10; this.comp.ratio.value = 3.5;
    this.comp.attack.value = 0.004; this.comp.release.value = 0.25;
    this.master.connect(this.comp);
    if (bypassClip) this.comp.connect(ctx.destination);
    else {
      this.clip = ctx.createWaveShaper(); this.clip.curve = softClipCurve(); this.clip.oversample = '2x';
      this.comp.connect(this.clip); this.clip.connect(ctx.destination);
    }
    // world (sfx + ambience) with underwater muffle
    this.world = ctx.createBiquadFilter(); this.world.type = 'lowpass'; this.world.frequency.value = 20000; this.world.Q.value = 0.7;
    this.world.connect(this.master);
    this.revIn = G(1);
    this.rev = ctx.createConvolver(); this.rev.buffer = makeImpulse(ctx, 2.6, 2.6, 0.75);
    this.revOut = G(0.5);
    this.revIn.connect(this.rev); this.rev.connect(this.revOut); this.revOut.connect(this.world);
    this.sfxDry = G(this._vol.sfx); this.sfxWet = G(this._vol.sfx);
    this.sfxDry.connect(this.world); this.sfxWet.connect(this.revIn);
    this.ambDry = G(this._vol.ambience); this.ambWet = G(this._vol.ambience);
    this.ambDuck = G(1); this.ambWetDuck = G(1);
    this.ambDry.connect(this.ambDuck); this.ambDuck.connect(this.world);
    this.ambWet.connect(this.ambWetDuck); this.ambWetDuck.connect(this.revIn);
    // speech: the narration goes straight to the master; voices in the world go through it (and its muffle)
    this.voiceIn = G(this._vol.voice); this.voiceIn.connect(this.master);
    this.voiceWorld = G(this._vol.voice); this.voiceWorld.connect(this.world);
    // music
    this.musicFilter = ctx.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 20000;
    this.musicDuck = G(1);
    this.musicIn = G(this._vol.music); this.musicRevIn = G(this._vol.music);
    this.musicRev = ctx.createConvolver(); this.musicRev.buffer = makeImpulse(ctx, 4, 2.2, 0.6);
    this.musicRevOut = G(0.7);
    this.musicIn.connect(this.musicDuck);
    this.musicRevIn.connect(this.musicRev); this.musicRev.connect(this.musicRevOut); this.musicRevOut.connect(this.musicDuck);
    this.musicDuck.connect(this.musicFilter); this.musicFilter.connect(this.master);
  }

  _noise(kind, stereo) { return this._buffers[(this._buffers[kind] ? kind : 'white') + (stereo ? '2' : '')]; }
  _dist(k) {
    const key = Math.round(k * 10);
    if (!this._curves.has(key)) this._curves.set(key, distCurve(k));
    return this._curves.get(key);
  }
  _warn(key, msg) { if (!this._warned.has(key)) { this._warned.add(key); console.warn('[audio] ' + msg); } }
  _canPlay() {
    if (!this.ctx) return false;
    if (this._offline) return true;
    if (this.ctx.state === 'running') return true;
    return this.ctx.state === 'suspended' && !this._userSuspended && typeof performance !== 'undefined' && performance.now() - this._initAt < 1500;
  }

  // ------------------------------------------------------------- volumes
  setVolumes(v = {}) {
    if (!v || typeof v !== 'object') return;
    for (const k of ['master', 'music', 'sfx', 'ambience', 'voice']) if (v[k] != null) this._vol[k] = clamp(num(v[k], this._vol[k]), 0, 1);
    if (v.amb != null) this._vol.ambience = clamp(num(v.amb, this._vol.ambience), 0, 1);
    this._applyVolumes(0.05);
  }
  _applyVolumes(tc) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, set = (n, val) => n.gain.setTargetAtTime(val, now, tc);
    set(this.master, this._vol.master);
    set(this.musicIn, this._vol.music); set(this.musicRevIn, this._vol.music);
    set(this.sfxDry, this._vol.sfx); set(this.sfxWet, this._vol.sfx);
    set(this.ambDry, this._vol.ambience); set(this.ambWet, this._vol.ambience);
    set(this.voiceIn, this._vol.voice); set(this.voiceWorld, this._vol.voice);
  }

  duck(amount = 0.5, seconds = 1) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime, target = 1 - clamp(num(amount, 0.5), 0, 1), hold = Math.max(0, num(seconds, 1));
    for (const g of [this.musicDuck, this.ambDuck, this.ambWetDuck]) {
      const p = g.gain;
      p.cancelScheduledValues(now); p.setValueAtTime(p.value, now);
      p.linearRampToValueAtTime(target, now + 0.15);
      p.setValueAtTime(target, now + 0.15 + hold);
      p.linearRampToValueAtTime(1, now + 0.15 + hold + 0.9);
    }
  }

  // ------------------------------------------------------------- listener
  setListener(pos, forward, up) {
    if (pos) { this._lpos.x = num(pos.x, this._lpos.x); this._lpos.y = num(pos.y, this._lpos.y); this._lpos.z = num(pos.z, this._lpos.z); }
    if (forward && Math.hypot(num(forward.x, 0), num(forward.y, 0), num(forward.z, 0)) > 1e-6) {
      this._lfwd.x = num(forward.x, 0); this._lfwd.y = num(forward.y, 0); this._lfwd.z = num(forward.z, 0);
    }
    if (up && Math.hypot(num(up.x, 0), num(up.y, 0), num(up.z, 0)) > 1e-6) {
      this._lup.x = num(up.x, 0); this._lup.y = num(up.y, 0); this._lup.z = num(up.z, 0);
    }
    if (!this.ctx) return;
    const l = this.ctx.listener, p = this._lpos, f = this._lfwd, u = this._lup;
    try {
      if (l.positionX) {
        l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
        l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
        l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;
      } else {
        l.setPosition(p.x, p.y, p.z);
        l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
      }
    } catch (e) { /* ignore */ }
  }
  _distTo(pos) {
    const p = this._lpos;
    return Math.hypot(num(pos.x, 0) - p.x, num(pos.y, 0) - p.y, num(pos.z, 0) - p.z);
  }
  _makePanner(pos, distance, owner) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = Math.max(0.5, distance * 0.15); p.maxDistance = 20000; p.rolloffFactor = 1;
    this._setPannerPos(p, pos);
    owner.nodes.push(p);
    return p;
  }
  _setPannerPos(p, pos) {
    const x = num(pos.x, 0), y = num(pos.y, 0), z = num(pos.z, 0);
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
  }

  // ------------------------------------------------------------- recorded speech
  // Plays a decoded AudioBuffer. With a position it is heard from there, otherwise close and centred.
  playBuffer(buffer, opts = {}) {
    if (!buffer || !this._canPlay()) return null;
    const ctx = this.ctx, now = ctx.currentTime, from = clamp(num(opts.offset, 0), 0, buffer.duration);
    if (from >= buffer.duration - 0.02) return null;
    const src = ctx.createBufferSource(), g = ctx.createGain(), owner = { nodes: [src, g] };
    src.buffer = buffer; src.connect(g);
    const vol = clamp(num(opts.volume, 1), 0, 3);
    g.gain.setValueAtTime(from > 0 ? 0 : vol, now);
    if (from > 0) g.gain.linearRampToValueAtTime(vol, now + 0.04);
    if (opts.position) {
      const d = this._distTo(opts.position), distance = Math.max(1, num(opts.distance, 25));
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = airCutoff(d); lp.Q.value = 0.5; owner.nodes.push(lp);
      const pan = this._makePanner(opts.position, distance, owner);
      g.connect(lp); lp.connect(pan); pan.connect(this.voiceWorld);
      const wet = ctx.createGain(); wet.gain.value = 0.16 * this._vol.voice * (1 + Math.min(2, d / distance)); owner.nodes.push(wet);
      lp.connect(wet); wet.connect(this.revIn);
    } else g.connect(this.voiceIn);
    src.onended = () => { for (const n of owner.nodes) { try { n.disconnect(); } catch (e) { /* gone */ } } };
    src.start(now, from);
    return {
      stop: (fade = 0.1) => {
        const t = ctx.currentTime;
        try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + fade); src.stop(t + fade + 0.02); } catch (e) { /* already ended */ }
      },
    };
  }

  // ------------------------------------------------------------- one-shots
  play(name, opts = {}) {
    if (!this._canPlay()) return null;
    const def = SOUNDS[name];
    if (!def) { this._warn('snd:' + name, `unknown sound "${name}"`); return null; }
    try { return this._play(def, opts || {}); } catch (e) { this._warn('err:' + name, `sound "${name}" failed: ${e.message}`); return null; }
  }

  _play(def, opts) {
    const ctx = this.ctx, now = ctx.currentTime;
    const bus = opts.bus || def.bus || 'sfx';
    const dry = bus === 'amb' ? this.ambDry : this.sfxDry, wet = bus === 'amb' ? this.ambWet : this.sfxWet;
    const distance = Math.max(1, num(opts.distance, def.dist ?? 30));
    const v = new Voice(this);
    v.input.gain.value = clamp(num(opts.volume, 1), 0, 4) * num(def.vol, 1);
    let t = Math.max(now + 0.005, num(opts.when, 0)), sendFrom = v.input, wetMul = 1;
    if (opts.position) {
      const d = this._distTo(opts.position);
      const lp = v.filter('lowpass', airCutoff(d), 0.5), pan = this._makePanner(opts.position, distance, v);
      v.input.connect(lp); lp.connect(pan); pan.connect(dry);
      sendFrom = lp; wetMul = 1 + Math.min(2, d / distance);
      if (d > 25) t += Math.min(1.2, d / 343); // speed of sound
    } else v.input.connect(dry);
    const send = num(def.send, 0.15);
    if (send > 0) { const s = v.gain(send * wetMul); sendFrom.connect(s); s.connect(wet); }
    v.t = t;
    this._register(v);
    const p = clamp(num(opts.pitch, 1), 0.25, 4);
    def.fn(v, t, p, this);
    if (v.live <= 0) v.cleanup();
    return { stop: (fade = 0.05) => v.kill(fade) };
  }

  _register(v) {
    this.voices = this.voices.filter((x) => !x.dead);
    while (this.voices.length >= MAX_VOICES) this.voices.shift().kill(0.03);
    this.voices.push(v);
  }

  // ------------------------------------------------------------- loops
  startLoop(name, opts = {}) {
    const h = new LoopHandle(this, name, opts || {});
    if (!LOOPS[name]) { this._warn('loop:' + name, `unknown loop "${name}"`); h.stopped = true; return h; }
    if (this.ctx) { try { this._materialize(h); } catch (e) { this._warn('lerr:' + name, `loop "${name}" failed: ${e.message}`); } }
    else this._pendingLoops.add(h);
    return h;
  }

  _materialize(h) {
    if (h.stopped) return;
    const def = LOOPS[h.name], ctx = this.ctx;
    const L = new Voice(this);
    L.t = ctx.currentTime + 0.02;
    L.vol = L.gain(0);
    L.input.connect(L.vol);
    L.dry = def.bus === 'amb' ? this.ambDry : this.sfxDry;
    const wet = def.bus === 'amb' ? this.ambWet : this.sfxWet;
    if (h.pos) this._attachPanner(h, L);
    else L.vol.connect(L.dry);
    if (def.send) { const s = L.gain(def.send); L.vol.connect(s); s.connect(wet); }
    L.api = def.build(this, L, h.params) || {};
    L.vol.gain.setValueAtTime(0, L.t); L.vol.gain.linearRampToValueAtTime(h.vol, L.t + 0.35);
    h.impl = L;
    if (h.pitch !== 1) this._loopPitch(h);
    this.loops.add(h);
  }
  _attachPanner(h, L) {
    const d = this._distTo(h.pos);
    L.air = L.filter('lowpass', airCutoff(d), 0.5);
    L.panner = this._makePanner(h.pos, h.distance, L);
    try { L.vol.disconnect(L.dry); } catch (e) { /* was not connected */ }
    L.vol.connect(L.air); L.air.connect(L.panner); L.panner.connect(L.dry);
  }
  _loopPosition(h) {
    const L = h.impl; if (!L || L.dead) return;
    if (!L.panner) this._attachPanner(h, L);
    else this._setPannerPos(L.panner, h.pos);
  }
  _loopPitch(h) {
    const L = h.impl; if (!L || L.dead) return;
    const now = this.ctx.currentTime, cents = 1200 * Math.log2(h.pitch);
    L.cents = cents;
    for (const o of L.oscs) { try { o.detune.setTargetAtTime(cents, now, 0.08); } catch (e) { /* ignore */ } }
    for (const b of L.bufs) { try { b.playbackRate.setTargetAtTime((b._base || 1) * h.pitch, now, 0.08); } catch (e) { /* ignore */ } }
  }

  // ------------------------------------------------------------- ambience
  setAmbience(a = {}) {
    if (!a || typeof a !== 'object') return;
    for (const k of Object.keys(this._amb)) if (a[k] != null) this._amb[k] = clamp(num(a[k], this._amb[k]), 0, 1);
    this._applyAmbience(false);
  }
  _applyAmbience(force) {
    if (!this.ctx) return;
    const a = this._amb, now = this.ctx.currentTime;
    const eff = {
      ocean: a.ocean, wind: Math.max(a.wind, a.storm * 0.85), rain: Math.max(a.rain, a.storm * 0.9),
      storm: a.storm, jungle: a.jungle, mangrove: a.mangrove * (1 - a.underwater), cave: a.cave, underwater: a.underwater,
    };
    for (const k of Object.keys(LAYERS)) {
      const lv = clamp(eff[k] || 0, 0, 1);
      if (!force && Math.abs((this._ambApplied[k] ?? -1) - lv) < 0.004) continue;
      this._ambApplied[k] = lv;
      let L = this.layers[k];
      if (lv > 0.001 && !L) L = this._buildLayer(k);
      if (!L) continue;
      L.level = lv;
      L.input.gain.setTargetAtTime(lv * LAYERS[k].base, now, 1.0);
      L.zeroAt = lv > 0.001 ? null : (L.zeroAt ?? now);
    }
    const fx = ['u', a.underwater, 'c', a.cave].join();
    if (force || fx !== this._ambApplied.fx) {
      this._ambApplied.fx = fx;
      const u = clamp(a.underwater, 0, 1);
      this.world.frequency.setTargetAtTime(20000 * Math.pow(420 / 20000, u), now, 0.12);
      this.musicFilter.frequency.setTargetAtTime(20000 * Math.pow(1400 / 20000, u), now, 0.2);
      this.revOut.gain.setTargetAtTime(0.5 * (1 + 2.2 * clamp(a.cave, 0, 1)), now, 0.4);
    }
  }
  _buildLayer(k) {
    const L = new Voice(this, this.ambDry);
    L.name = k; L.level = 0; L.zeroAt = null;
    L.input.gain.value = 0;
    L.t = this.ctx.currentTime + 0.02;
    LAYERS[k].build(this, L);
    this.layers[k] = L;
    return L;
  }

  // ------------------------------------------------------------- music
  setMusic(state) {
    const name = state == null ? 'none' : String(state);
    if (name !== 'none' && !MUSIC[name]) { this._warn('mus:' + name, `unknown music state "${name}"`); return; }
    if (!this.ctx) { this._musicWanted = name; return; }
    if (this._musicWanted === name && (name === 'none' || (this._musicCur && !this._musicCur.fading))) return;
    this._musicWanted = name;
    if (this._musicCur) this._fadeMusic(this._musicCur, MUSIC[name]?.fade ?? 3);
    this._musicCur = null;
    if (name === 'none') return;
    try { this._musicCur = this._newMusic(name); } catch (e) { this._warn('merr:' + name, `music "${name}" failed: ${e.message}`); }
  }
  _newMusic(name) {
    const def = MUSIC[name], now = this.ctx.currentTime;
    const host = new Voice(this, this.musicIn);
    const send = host.gain(def.send); host.input.connect(send); send.connect(this.musicRevIn);
    const st = { name, def, host, out: host.input, i: 0, next: now + 0.12, beds: [], fading: false, stopAt: Infinity };
    st.out.gain.setValueAtTime(0, now); st.out.gain.linearRampToValueAtTime(1, now + (def.fade ?? 3));
    def.init(this, st);
    this.musicStates.push(st);
    return st;
  }
  _fadeMusic(st, sec) {
    if (st.fading) return;
    st.fading = true;
    const now = this.ctx.currentTime, g = st.out.gain;
    g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(0, now + sec);
    st.stopAt = now + sec;
    for (const b of st.beds) { try { const bg = b.input.gain; bg.setValueAtTime(1, now); bg.linearRampToValueAtTime(0, now + sec); } catch (e) { /* ignore */ } }
  }
  _scheduleMusic(st, now, until) {
    const stepDur = 60 / st.def.bpm / 4;
    if (st.next < now - 0.1) { const skip = Math.ceil((now - st.next) / stepDur); st.i += skip; st.next += skip * stepDur; }
    const limit = Math.min(until, st.stopAt);
    while (st.next < limit) {
      try { st.def.step(this, st, st.i, st.next); } catch (e) { this._warn('mstep:' + st.name, `music step failed: ${e.message}`); }
      st.i++; st.next += stepDur;
    }
  }
  // Schedules `seconds` of a music state immediately (used for offline rendering / tests).
  _renderMusicPreview(name, seconds) {
    if (!this.ctx || !MUSIC[name]) return;
    this.setMusic(name);
    const st = this._musicCur;
    if (st) this._scheduleMusic(st, this.ctx.currentTime, this.ctx.currentTime + seconds);
  }

  // ------------------------------------------------------------- scheduler
  _tick() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime, until = now + LOOKAHEAD;
    try {
      for (const st of this.musicStates) if (now < st.stopAt) this._scheduleMusic(st, now, until);
      for (let i = this.musicStates.length - 1; i >= 0; i--) {
        const st = this.musicStates[i];
        if (now > st.stopAt + 6) {
          for (const b of st.beds) b.kill(0.01);
          st.host.cleanup();
          this.musicStates.splice(i, 1);
        }
      }
    } catch (e) { this._warn('tick:music', 'music tick failed: ' + e.message); }
    for (const k of Object.keys(this.layers)) {
      const L = this.layers[k];
      try {
        if (L.zeroAt != null && now - L.zeroAt > 8) { L.kill(0.2); delete this.layers[k]; delete this._ambApplied[k]; continue; }
        LAYERS[k].tick?.(this, L, now, until);
      } catch (e) { this._warn('tick:' + k, `ambience "${k}" tick failed: ${e.message}`); }
    }
    for (const h of this.loops) {
      const L = h.impl;
      if (!L || L.dead) continue;
      try {
        L.api.tick?.(now, until);
        if (L.air && h.pos) L.air.frequency.setTargetAtTime(airCutoff(this._distTo(h.pos)), now, 0.1);
      } catch (e) { this._warn('tick:loop:' + h.name, `loop "${h.name}" tick failed: ${e.message}`); }
    }
  }

  // Tear everything down (optional; the game never needs to call this).
  dispose() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
    for (const h of [...this.loops]) h.stop(0.01);
    for (const v of this.voices) v.kill(0.01);
    try { this.ctx?.close?.(); } catch (e) { /* ignore */ }
    this.ctx = null;
  }
}

AudioEngine.SOUNDS = Object.keys(SOUNDS);
AudioEngine.LOOPS = Object.keys(LOOPS);
AudioEngine.MUSIC = ['none', ...Object.keys(MUSIC)];

export default AudioEngine;
