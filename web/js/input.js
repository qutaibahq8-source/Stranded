// Keyboard + mouse input with pointer lock (and a click-drag fallback when lock is unavailable).
// A gamepad (gamepad.js) feeds the same state: virtual keys, mouse buttons and wheel, plus analog
// move / look / flight axes.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressedSet = new Set();
    this.releasedSet = new Set();
    this.mouse = { dx: 0, dy: 0, left: false, right: false, leftPressed: false, rightPressed: false, leftReleased: false, wheel: 0 };
    this.locked = false;
    this.wantLock = false;
    this.dragLook = false;
    this.enabled = true;
    this.lockFailed = false;
    this.virtual = new Set();                         // keys held by a gamepad
    this.move = { x: 0, z: 0, active: false };        // analog move, -1..1 (z < 0 is forward)
    this.look = { x: 0, y: 0 };                       // analog look rate, -1..1
    this.flight = { roll: 0, pitch: 0, active: false };

    addEventListener('keydown', (e) => {
      if (!e.isTrusted) return; // synthetic keys are UI navigation, not gameplay
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (!this.down.has(e.code)) this.pressedSet.add(e.code);
      this.down.add(e.code);
      if (this.enabled && ['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => { if (!e.isTrusted) return; this.down.delete(e.code); this.releasedSet.add(e.code); });
    addEventListener('blur', () => { this.down.clear(); this.mouse.left = this.mouse.right = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (this.wantLock && !this.locked) this.requestLock();
      if (e.button === 0) { this.mouse.left = true; this.mouse.leftPressed = true; }
      if (e.button === 2) { this.mouse.right = true; this.mouse.rightPressed = true; }
      if (!this.locked) this.dragLook = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.mouse.left = false; this.mouse.leftReleased = true; }
      if (e.button === 2) this.mouse.right = false;
      this.dragLook = false;
    });
    addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked || this.dragLook) { this.mouse.dx += e.movementX || 0; this.mouse.dy += e.movementY || 0; }
    });
    canvas.addEventListener('wheel', (e) => { this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; this.onLockChange?.(this.locked); });
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; });
  }

  requestLock() {
    if (this.locked) return;
    try {
      const p = this.canvas.requestPointerLock?.({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { const q = this.canvas.requestPointerLock?.(); q?.catch?.(() => { this.lockFailed = true; }); } catch { this.lockFailed = true; } });
    } catch { this.lockFailed = true; }
  }
  releaseLock() { if (document.pointerLockElement) document.exitPointerLock?.(); }

  isDown(code) { return this.enabled && (this.down.has(code) || this.virtual.has(code)); }
  pressed(code) { return this.enabled && this.pressedSet.has(code); }
  consumeMouse() { const d = { dx: this.mouse.dx, dy: this.mouse.dy }; this.mouse.dx = 0; this.mouse.dy = 0; return d; }

  // call at the end of every frame
  endFrame() {
    this.pressedSet.clear(); this.releasedSet.clear();
    this.mouse.leftPressed = this.mouse.rightPressed = this.mouse.leftReleased = false;
    this.mouse.wheel = 0;
  }
}
