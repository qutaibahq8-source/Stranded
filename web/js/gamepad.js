// Gamepad support (standard mapping: Xbox, PlayStation, Switch Pro, Steam Deck).
//
// Polled once per frame before the game updates. While playing, the pad
// drives the same Input the keyboard and mouse use (virtual keys, mouse
// buttons, wheel) plus analog move/look. In menus it drives the UI through
// ui.gamepadNav(). The UI switches its button prompts to whichever device
// was used last.
//
//   Left stick   move (click: sprint)      Right stick  look
//   RT / LT      attack / aim              RB / LB      next / previous item
//   A            jump, swim up             B            crouch, dive
//   X            interact, or reload       Y            inventory
//   D-pad up     use held item             D-pad down   holster
//   D-pad left   map                       Menu         pause   View  map
//   D-pad right  manage an animal or piece of your base, otherwise follow / stay
//   Riding: LB changes the view, X gets down.
//   Flying: left stick fly, RT/LT throttle, LB/RB rudder.

const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const STICK_DZ = 0.17;    // radial dead zone
const TRIGGER_ON = 0.32;
const REPEAT_FIRST = 0.38, REPEAT_NEXT = 0.11; // menu auto-repeat (s)

export { B as GP_BUTTONS };

// Radial dead zone, rescaled so motion starts smoothly at the edge of it.
function stick(x, y) {
  const m = Math.hypot(x, y);
  if (m < STICK_DZ) return [0, 0, 0];
  const k = Math.min(1, (m - STICK_DZ) / (1 - STICK_DZ));
  return [(x / m) * k, (y / m) * k, k];
}

export class GamepadInput {
  constructor({ input, ui, G }) {
    this.input = input; this.ui = ui; this.G = G;
    this.prev = new Array(17).fill(0);
    this.cur = new Array(17).fill(0);
    this.mode = 'kbm';
    this.held = new Set();   // virtual key codes this pad is holding
    this.sprintLatch = false;
    this.rep = { dir: null, t: 0 };
    this.mouseL = false; this.mouseR = false;
    this.padIndex = -1;
    this.lastRumble = 0;
    this.supported = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';

    // Any real keyboard or mouse use hands the prompts back to the keyboard.
    const toKbm = (e) => { if (e.isTrusted) this.setMode('kbm'); };
    addEventListener('keydown', toKbm, true);
    addEventListener('mousedown', toKbm, true);
    addEventListener('mousemove', (e) => { if (e.isTrusted && Math.abs(e.movementX) + Math.abs(e.movementY) > 3) this.setMode('kbm'); }, true);
    addEventListener('gamepadconnected', (e) => { this.G.ui?.notify?.(`Controller connected: ${(e.gamepad?.id || 'gamepad').split('(')[0].trim().slice(0, 40)}`, 'info'); });
    addEventListener('gamepaddisconnected', () => { this.releaseAll(); if (this.mode === 'gamepad') this.G.ui?.notify?.('Controller disconnected', 'warn'); });

    // Rumble on the events that should be felt.
    const bus = G.bus;
    bus.on('player:hurt', ({ amount = 10 } = {}) => this.rumble(Math.min(1, 0.25 + amount / 40), Math.min(1, 0.35 + amount / 30), 140 + Math.min(260, amount * 8)));
    bus.on('weapon:fired', ({ id } = {}) => (id === 'rifle' ? this.rumble(0.55, 0.9, 110) : this.rumble(0.25, 0.6, 70)));
    bus.on('player:died', () => this.rumble(1, 1, 600));
    bus.on('plane:installed', () => this.rumble(0.3, 0.2, 160));
    bus.on('plane:crashed', () => this.rumble(1, 1, 900));
  }

  setMode(m) {
    if (this.mode === m) return;
    this.mode = m;
    if (m === 'kbm') this.releaseAll();
    this.ui?.setInputMode?.(m);
  }

  pad() {
    if (!this.supported) return null;
    let pads;
    try { pads = navigator.getGamepads(); } catch { return null; }
    if (!pads) return null;
    const p = pads[this.padIndex];
    if (p && p.connected) return p;
    // Pick the first connected pad, preferring the standard mapping.
    let best = null;
    for (const q of pads) if (q && q.connected && (!best || (q.mapping === 'standard' && best.mapping !== 'standard'))) best = q;
    this.padIndex = best ? best.index : -1;
    return best;
  }

  rumble(weak, strong, ms) {
    if (this.mode !== 'gamepad' || this.G.settings?.gamepadRumble === false) return;
    const now = performance.now();
    if (now - this.lastRumble < 50) return;
    this.lastRumble = now;
    const p = this.pad();
    const act = p?.vibrationActuator;
    try { act?.playEffect?.('dual-rumble', { duration: ms, weakMagnitude: weak, strongMagnitude: strong }); } catch { /* unsupported */ }
  }

  // ------------------------------------------------------------- holding keys
  hold(code, on) {
    const I = this.input;
    if (on && !this.held.has(code)) { this.held.add(code); if (!I.virtual.has(code)) I.pressedSet.add(code); I.virtual.add(code); }
    else if (!on && this.held.has(code)) { this.held.delete(code); I.virtual.delete(code); I.releasedSet.add(code); }
  }
  setMouse(btn, on) {
    const m = this.input.mouse;
    if (btn === 'left') {
      if (on && !this.mouseL) { this.mouseL = true; m.left = true; m.leftPressed = true; }
      else if (!on && this.mouseL) { this.mouseL = false; m.left = false; m.leftReleased = true; }
    } else {
      if (on && !this.mouseR) { this.mouseR = true; m.right = true; m.rightPressed = true; }
      else if (!on && this.mouseR) { this.mouseR = false; m.right = false; }
    }
  }
  releaseAll() {
    for (const c of [...this.held]) this.hold(c, false);
    this.setMouse('left', false); this.setMouse('right', false);
    const I = this.input;
    I.move.x = I.move.z = 0; I.move.active = false;
    I.look.x = I.look.y = 0;
    I.flight.roll = I.flight.pitch = 0; I.flight.active = false;
    this.sprintLatch = false;
  }

  down(i) { return this.cur[i] > (i === B.LT || i === B.RT ? TRIGGER_ON : 0.5); }
  edge(i) { return this.down(i) && !(this.prev[i] > (i === B.LT || i === B.RT ? TRIGGER_ON : 0.5)); }

  // ------------------------------------------------------------------ poll
  poll(dt) {
    const p = this.pad();
    if (!p) { if (this.held.size || this.mouseL || this.mouseR) this.releaseAll(); return; }
    for (let i = 0; i < 17; i++) { const b = p.buttons[i]; this.cur[i] = b ? (b.value || (b.pressed ? 1 : 0)) : 0; }
    const ax = p.axes || [];
    const [lx, ly, lm] = stick(ax[0] || 0, ax[1] || 0);
    const [rx, ry, rm] = stick(ax[2] || 0, ax[3] || 0);

    let active = lm > 0.2 || rm > 0.2;
    for (let i = 0; i < 17 && !active; i++) if (this.cur[i] > 0.5) active = true;
    if (active) this.setMode('gamepad');

    if (this.mode === 'gamepad') {
      const G = this.G, ui = this.ui;
      const inMenu = !!ui?.isOverlayOpen?.() || (G.state !== 'playing' && G.state !== 'flight');
      if (inMenu) { if (this.held.size || this.mouseL || this.mouseR || this.input.move.active) this.releaseAll(); this.menu(dt, lx, ly, rx, ry); }
      else if (G.state === 'flight') this.flight(lx, ly);
      else this.play(lx, ly, lm, rx, ry);
    }
    for (let i = 0; i < 17; i++) this.prev[i] = this.cur[i];
  }

  play(lx, ly, lm, rx, ry) {
    const I = this.input, G = this.G;
    // move: forward is -z, like W
    I.move.x = lx; I.move.z = ly; I.move.active = lm > 0;
    // look: squared response for fine aim, full speed at the rim
    const curve = (v) => Math.sign(v) * v * v;
    I.look.x = curve(rx); I.look.y = curve(ry);
    // sprint: click the left stick; ends when you stop pushing forward
    if (this.edge(B.L3)) this.sprintLatch = !this.sprintLatch;
    if (lm < 0.3 || ly > -0.25) this.sprintLatch = false;
    this.hold('ShiftLeft', this.sprintLatch);
    this.setMouse('left', this.down(B.RT));
    this.setMouse('right', this.down(B.LT));
    this.hold('Space', this.down(B.A));
    this.hold('KeyC', this.down(B.B));
    // X: interact with what's in front of you, otherwise reload
    if (this.edge(B.X)) this.xCode = G.lookTarget || G.player?.mount ? 'KeyE' : 'KeyR';
    if (this.xCode) { this.hold(this.xCode, this.down(B.X)); if (!this.down(B.X)) this.xCode = null; }
    this.hold('Tab', this.down(B.Y));
    this.hold('KeyF', this.down(B.UP));
    this.hold('KeyQ', this.down(B.DOWN));
    this.hold('KeyM', this.down(B.LEFT) || this.down(B.VIEW));
    this.hold('Escape', this.down(B.MENU));
    if (G.player?.mount) { this.hold('KeyV', this.down(B.LB)); }
    else {
      this.hold('KeyV', false);
      if (this.edge(B.RB)) I.mouse.wheel += 1;
      if (this.edge(B.LB)) I.mouse.wheel -= 1;
    }
    // D-pad right: manage what is in front of you, or call tamed animals (again: tell them to stay)
    if (this.edge(B.RIGHT)) { if (G.survival?.alt) this.rCode = 'KeyG'; else { this.calls = !this.calls; this.rCode = this.calls ? 'KeyJ' : 'KeyU'; } }
    if (this.rCode) { this.hold(this.rCode, this.down(B.RIGHT)); if (!this.down(B.RIGHT)) this.rCode = null; }
  }

  flight(lx, ly) {
    const I = this.input, inv = this.G.settings.invertY ? -1 : 1;
    I.flight.roll = lx; I.flight.pitch = ly * inv; I.flight.active = Math.abs(lx) + Math.abs(ly) > 0;
    I.move.active = false; I.look.x = I.look.y = 0;
    this.hold('KeyW', this.down(B.RT));
    this.hold('KeyS', this.down(B.LT));
    this.hold('KeyQ', this.down(B.LB));
    this.hold('KeyE', this.down(B.RB));
    this.hold('Escape', this.down(B.MENU));
  }

  menu(dt, lx, ly, rx, ry) {
    const ui = this.ui;
    if (!ui?.gamepadNav) return;
    // map: sticks pan and triggers zoom
    if (ui.mapOpen?.()) {
      const zoom = (this.cur[B.RT] || 0) - (this.cur[B.LT] || 0);
      if (lx || ly || rx || ry || Math.abs(zoom) > 0.1) ui.gamepadMap?.((lx + rx) * dt, (ly + ry) * dt, zoom * dt);
    }
    // direction with auto-repeat (D-pad or left stick)
    let dir = null;
    if (this.down(B.UP) || ly < -0.55) dir = 'up';
    else if (this.down(B.DOWN) || ly > 0.55) dir = 'down';
    else if (this.down(B.LEFT) || lx < -0.55) dir = 'left';
    else if (this.down(B.RIGHT) || lx > 0.55) dir = 'right';
    if (dir && !ui.mapOpen?.()) {
      if (dir !== this.rep.dir) { this.rep.dir = dir; this.rep.t = REPEAT_FIRST; ui.gamepadNav(dir); }
      else { this.rep.t -= dt; if (this.rep.t <= 0) { this.rep.t = REPEAT_NEXT; ui.gamepadNav(dir); } }
    } else if (!dir) this.rep.dir = null;
    if (this.edge(B.A)) ui.gamepadNav('accept');
    if (this.edge(B.B)) ui.gamepadNav('back');
    if (this.edge(B.X)) ui.gamepadNav('alt');
    if (this.edge(B.Y)) ui.gamepadNav('inventory');
    if (this.edge(B.LB)) ui.gamepadNav('prevTab');
    if (this.edge(B.RB)) ui.gamepadNav('nextTab');
    if (this.edge(B.MENU)) ui.gamepadNav('menu');
    if (this.edge(B.VIEW)) ui.gamepadNav('view');
  }
}
