// Interface for levels, animals and bases: the name tag over an animal, the riding panel, experience and load bars,
// numbers that fly off what is hit, and the panels for an animal, a chest and the level screen.
import { icon, itemIcon } from './icons.js';
import { RECIPE_GROUPS, STATIONS } from '../data.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pc = (v) => `${Math.round(Math.max(0, Math.min(1, v || 0)) * 100)}%`, bar = (cls, v) => `<span class="sb ${cls}"><i style="transform:scaleX(${Math.max(0, Math.min(1, v || 0)).toFixed(3)})"></i></span>`;
const SEX = { male: '♂', female: '♀' };

export const HUD_HTML = `
  <div class="hud-tag" hidden></div>
  <div class="hud-ride" hidden></div>
  <div class="hud-float"></div>
  <div class="hud-alt" hidden></div>
  <div class="hud-lvl"><span class="lv-n">1</span><span class="lv-b"><i></i></span><span class="lv-x"></span><span class="lv-w">${icon('weight')}<b></b></span></div>`;
export const PANEL_HTML = '<div class="sui-overlay sui-x" hidden><div class="panel xp-panel" role="dialog"></div></div>';

export function createSurvivalUI({ root, emit, snd, ITEMS }) {
  const $ = (s, r = root) => r.querySelector(s), tagEl = $('.hud-tag'), rideEl = $('.hud-ride'), floatEl = $('.hud-float'), altEl = $('.hud-alt'), lvl = $('.hud-lvl'), lvN = $('.lv-n', lvl), lvB = $('.lv-b i', lvl), lvX = $('.lv-x', lvl), lvW = $('.lv-w', lvl), lvWb = $('.lv-w b', lvl);
  const X = $('.sui-x'), panel = $('.xp-panel', X), last = {};
  const put = (el, html) => { if (last[el.className] === html) return; last[el.className] = html; el.innerHTML = html; el.hidden = !html; };

  // ------------------------------------------------------------------ while playing
  function hud(s) {
    const d = s.dino, t = d?.tag, r = d?.ride;
    put(tagEl, t ? `<div class="tg-n${t.tamed ? ' mine' : ''}">${esc(t.name)}<small>${SEX[t.sex] || ''}</small><b>${t.level}</b></div><div class="tg-l">${esc(t.state || t.species)}</div>${t.dead ? '' : bar('hp', Math.round(t.health * 100) / 100)}${t.torpor != null ? bar('tp', Math.round(t.torpor * 50) / 50) : ''}${t.tame != null ? bar('tm', Math.round(t.tame * 100) / 100) + `<div class="tg-l">${pc(t.tame)} tamed</div>` : ''}` : '');
    put(rideEl, r ? `<div class="rd-n">${icon('paw')}${esc(r.name)}<b>${r.level}</b></div>${bar('hp', Math.round(r.health * 100) / 100)}${bar('st', Math.round(r.stamina * 50) / 50)}${r.points ? `<div class="rd-p">${r.points} point${r.points > 1 ? 's' : ''} to spend</div>` : ''}` : '');
    put(altEl, s.alt ? `<kbd class="ik-kb">${esc(s.alt.key || 'G')}</kbd><span class="ik-gp gpb">D-pad →</span><span>${esc(s.alt.text)}</span>` : '');
    const L = s.level; if (L) {
      if (last.ln !== L.level) { last.ln = L.level; lvN.textContent = L.level; } const k = Math.round(L.k * 200) / 200; if (last.lk !== k) { last.lk = k; lvB.style.transform = `scaleX(${k})`; }
      const x = L.recent > 0 ? `+${L.recent < 10 ? Math.round(L.recent * 10) / 10 : Math.round(L.recent)} XP` : L.points || L.bp > 9 ? 'K · points to spend' : ''; if (last.lx !== x) { last.lx = x; lvX.textContent = x; lvX.classList.toggle('pts', !L.recent && !!x); }
      const w = `${Math.round(L.kg)} / ${Math.round(L.max)} kg`, c = L.load > 1 ? 'over' : L.load > .75 ? 'heavy' : ''; if (last.lw !== w + c) { last.lw = w + c; lvWb.textContent = w; lvW.className = 'lv-w ' + c; }
    }
  }

  // ------------------------------------------------------------------ numbers in the world
  const pool = []; let camera = null;
  function spawn(p, text, cls) { let f = pool.find((q) => q.t <= 0); if (!f) { if (pool.length > 26) f = pool.reduce((a, b) => (a.t < b.t ? a : b)); else { f = { el: document.createElement('div') }; floatEl.appendChild(f.el); pool.push(f); } } Object.assign(f, { x: p.x + (Math.random() - .5) * .3, y: p.y, z: p.z + (Math.random() - .5) * .3, t: 1.1, dx: (Math.random() - .5) * 30 }); f.el.textContent = text; f.el.className = 'fl-t ' + (cls || ''); f.el.hidden = false; }
  const floaters = {
    hit: (p, n, blunt) => spawn(p, String(Math.max(1, Math.round(n))), blunt ? 'blunt' : n > 60 ? 'big' : ''), text: (p, s, cls) => spawn(p, s, cls),
    update(dt, cam) { camera = cam; const w = innerWidth, h = innerHeight, e = cam.matrixWorldInverse.elements, q = cam.projectionMatrix.elements; for (const f of pool) { if (f.t <= 0) continue; f.t -= dt; if (f.t <= 0) { f.el.hidden = true; continue; } const u = 1.1 - f.t, x = f.x, y = f.y + u * .55, z = f.z, vx = e[0] * x + e[4] * y + e[8] * z + e[12], vy = e[1] * x + e[5] * y + e[9] * z + e[13], vz = e[2] * x + e[6] * y + e[10] * z + e[14]; if (vz > -.2) { f.el.style.opacity = 0; continue; } const sx = (q[0] * vx / -vz * .5 + .5) * w, sy = (.5 - q[5] * vy / -vz * .5) * h; f.el.style.transform = `translate3d(${(sx + f.dx * u).toFixed(1)}px,${sy.toFixed(1)}px,0) translate(-50%,-50%) scale(${(u < .12 ? .6 + u * 5 : 1.2 - Math.min(.2, (u - .12) * .8)).toFixed(2)})`; f.el.style.opacity = Math.min(1, f.t * 2.4).toFixed(2); } },
    clear() { for (const f of pool) { f.t = 0; f.el.hidden = true; } },
  };

  // ------------------------------------------------------------------ panels
  let kind = null, M = null, tab = 'body', group = 'all';
  const slot = (s, i, from, dim) => `<div class="sl${dim ? ' is-dim' : ''}" data-x="move" data-from="${from}" data-i="${i}" title="${s ? esc(ITEMS[s.id]?.name) : ''}">${s ? `<span class="sl-ic">${itemIcon(ITEMS, s.id)}</span>${s.count > 1 ? `<span class="sl-n">${s.count}</span>` : ''}` : ''}</div>`;
  const grid = (slots, from, ok) => `<div class="inv-grid x-grid">${slots.map((s, i) => slot(s, i, from, s && ok && !ok(s.id))).join('')}</div>`;
  const head = (t, sub, k) => `<header><div><h2>${t}</h2>${sub ? `<div class="x-sub">${sub}</div>` : ''}</div><div class="foot-keys"><span>${k || 'Click to move a stack'}</span><span><kbd>Esc</kbd> Close</span><button class="btn small" data-x="close">Close</button></div></header>`;
  const V = {
    chest: (m) => `${head('Storage chest', `${m.used} of ${m.chest.length} places used`)}<div class="x-two"><section><div class="inv-lbl"><span>You</span><span>${Math.round(m.kg)} / ${Math.round(m.carry)} kg</span></div>${grid(m.mine, 'mine')}<div class="x-act"><button class="btn small" data-x="storeAll">Store materials</button></div></section><section><div class="inv-lbl"><span>Chest</span><span>${Math.round(m.chestKg)} kg</span></div>${grid(m.chest, 'chest')}<div class="x-act"><button class="btn small" data-x="takeAll">Take everything</button></div></section></div>`,
    creature: (m) => {
      const food = (id) => m.foods.find((f) => f.id === id) || id === 'sedative', foods = m.foods.map((f) => `<span class="cc${f.have ? '' : ' miss'}">${icon(ITEMS[f.id]?.icon)}${esc(ITEMS[f.id]?.name)}<b>${f.have}${m.ko ? ` · needs ${f.need}` : ''}</b></span>`).join('');
      const title = m.tamed ? `<input class="x-name" data-x="name" maxlength="18" value="${esc(m.name)}" aria-label="Name">` : esc(m.species), line = `${esc(m.species)} · <i>${esc(m.latin)}</i> · ${SEX[m.sex]} · level ${m.level}`;
      const mid = m.ko ? `<div class="x-box"><div class="x-row"><span>Health</span>${bar('hp', m.health)}<b>${pc(m.health)}</b></div><div class="x-row"><span>Asleep</span>${bar('tp', m.torpor)}<b>${m.wake}</b></div><div class="x-row"><span>Trust</span>${bar('tm', m.tame)}<b>${pc(m.tame)}</b></div><p>${m.eating ? 'It eats by itself from what you give it. Keep it asleep with sedatives until it trusts you.' : 'Give it food it likes. It eats while it sleeps, and trusts you more with every mouthful.'}</p><div class="x-act"><button class="btn small primary" data-x="feed"${m.canFeed ? '' : ' disabled'}>Give its favourite food</button><button class="btn small" data-x="sedate"${m.sedatives ? '' : ' disabled'}>Use a sedative (${m.sedatives})</button></div></div>`
        : `<div class="x-box"><div class="x-row"><span>Health</span>${bar('hp', m.health)}<b>${m.hp} / ${m.maxHp}</b></div><div class="x-row"><span>Stamina</span>${bar('st', m.stamina)}<b>${m.maxStamina}</b></div><div class="x-row"><span>Hunger</span>${bar('fd', 1 - m.hunger)}<b>${m.hunger > .7 ? 'hungry' : 'fed'}</b></div><div class="x-row"><span>Level ${m.level}</span>${bar('xp', m.xp)}<b>${m.points ? `${m.points} to spend` : ''}</b></div><div class="x-pts">${m.stats.map((s) => `<button class="btn small" data-x="point" data-k="${s.id}"${m.points ? '' : ' disabled'}>${esc(s.name)} <b>+${s.n}</b></button>`).join('')}</div></div>
        <div class="x-box"><div class="inv-lbl"><span>Orders</span><span></span></div><div class="x-seg">${[['follow', 'Follow me'], ['stay', 'Stay here']].map(([k, n]) => `<button class="btn small${m.order === k ? ' primary' : ''}" data-x="order" data-k="${k}">${n}</button>`).join('')}</div><div class="x-seg">${[['passive', 'Peaceful'], ['defend', 'Defend me'], ['hunt', 'Attack']].map(([k, n]) => `<button class="btn small${m.stance === k ? ' primary' : ''}" data-x="stance" data-k="${k}">${n}</button>`).join('')}</div>
        ${m.saddle ? `<div class="x-seg"><button class="btn small${m.saddled || m.hasSaddle ? ' primary' : ''}" data-x="${m.saddled ? 'ride' : 'saddle'}"${m.saddled || m.hasSaddle ? '' : ' disabled'}>${m.saddled ? 'Ride' : m.hasSaddle ? 'Put the saddle on' : `Needs a ${esc(ITEMS[m.saddle].name)}`}</button>${m.saddled ? '<button class="btn small" data-x="unsaddle">Take the saddle off</button>' : ''}</div>` : '<p>Too small to ride.</p>'}</div>`;
      return `${head(title, line)}<div class="x-three"><section><div class="inv-lbl"><span>You</span><span>${Math.round(m.kg)} / ${Math.round(m.carry)} kg</span></div>${grid(m.mine, 'mine', m.ko ? food : null)}<div class="inv-lbl x-eat"><span>${m.ko ? 'It eats' : 'Food'}</span><span></span></div><div class="cr-cost">${foods}</div></section><section>${mid}<div class="inv-lbl"><span>${m.ko ? 'Given to it' : 'Saddlebags'}</span><span>${Math.round(m.packKg)} kg</span></div>${grid(m.pack, 'pack')}</section></div>`;
    },
    levels: (m) => `${head(`Level ${m.level}`, `${m.xp} of ${m.need} experience to level ${m.level + 1}`, ' ')}<div class="x-tabs"><button class="btn small${tab === 'body' ? ' primary' : ''}" data-x="tab" data-k="body">Body${m.points ? ` · ${m.points}` : ''}</button><button class="btn small${tab === 'prints' ? ' primary' : ''}" data-x="tab" data-k="prints">Blueprints · ${m.bp} points</button>${bar('xp', m.xp / m.need)}</div>${tab === 'body'
      ? `<div class="x-body"><div class="x-stats">${m.stats.map((s) => `<div class="x-stat"><span class="x-ic">${icon(s.icon)}</span><div><b>${esc(s.name)}</b><small>${esc(s.desc)}</small></div><span class="x-v">${Math.round(s.value * 10) / 10}${s.unit ? ' ' + s.unit : ''}</span><button class="btn small${m.points ? ' primary' : ''}" data-x="stat" data-k="${s.id}"${m.points ? '' : ' disabled'} aria-label="Raise ${esc(s.name)}">+${s.per}</button></div>`).join('')}</div><p class="x-hint">${m.points ? 'Each level gives one point.' : 'No points to spend. Gather, craft, explore, hunt and tame to gain experience.'}</p></div>`
      : `<div class="x-body"><div class="x-seg x-groups">${['all', ...new Set(m.prints.map((p) => p.group))].map((g) => `<button class="btn small${group === g ? ' primary' : ''}" data-x="group" data-k="${g}">${g === 'all' ? 'All' : esc(RECIPE_GROUPS[g] || g)}</button>`).join('')}</div><div class="x-prints">${m.prints.filter((p) => group === 'all' || p.group === group).map((p) => `<div class="x-print${p.known ? ' known' : p.can ? ' can' : ''}"><div class="cr-ic">${itemIcon(ITEMS, p.out.id)}</div><div class="x-pn"><b>${esc(ITEMS[p.out.id].name)}</b><small>${p.known ? 'Known' : `Level ${p.level} · ${p.price} points`}</small><div class="x-pc">${Object.entries(p.cost).map(([id, n]) => `${n} ${esc(ITEMS[id].name.toLowerCase())}`).join(', ')}${p.station ? ` · at ${STATIONS[p.station]}` : ''}</div></div>${p.known ? `<span class="x-ok">${icon('check')}</span>` : `<button class="btn small${p.can ? ' primary' : ''}" data-x="learn" data-k="${p.id}"${p.can ? '' : ' disabled'}>Learn</button>`}</div>`).join('')}</div></div>`}`,
  };
  function render() {
    const sc = panel.querySelector('.x-body, .x-prints'), top = sc?.scrollTop || 0, a = document.activeElement, key = a && panel.contains(a) ? [a.dataset.x, a.dataset.k, a.dataset.i, a.dataset.from] : null;
    if (key?.[0] === 'name') return;                                          // do not pull the field out from under the writer
    panel.className = `panel xp-panel is-${kind}`; panel.innerHTML = V[kind](M); const s2 = panel.querySelector('.x-body, .x-prints'); if (s2) s2.scrollTop = top;
    if (key) [...panel.querySelectorAll('[data-x]')].find((e) => e.dataset.x === key[0] && e.dataset.k === key[1] && e.dataset.i === key[2] && e.dataset.from === key[3])?.focus({ preventScroll: true });
  }
  // a button must not be rebuilt under a finger that is still on it
  let held = false, late = false; X.addEventListener('pointerdown', () => { held = true; }); addEventListener('pointerup', () => { held = false; if (late) { late = false; setTimeout(() => kind && render(), 0); } });
  function open(k, m, o = {}) { if (o.tab) tab = o.tab; kind = k; M = m; X.hidden = false; render(); }
  function close() { kind = null; M = null; X.hidden = true; panel.innerHTML = ''; }
  X.addEventListener('click', (e) => {
    if (e.target === X) { emit('ui:panel', { kind, act: 'close' }); return; } const b = e.target.closest('[data-x]'); if (!b || b.dataset.x === 'name' || b.disabled) return; const act = b.dataset.x;
    if (act === 'tab') { tab = b.dataset.k; snd('ui_click'); render(); return; } if (act === 'group') { group = b.dataset.k; snd('ui_click'); render(); return; }
    snd('ui_click'); emit('ui:panel', { kind, act, k: b.dataset.k, from: b.dataset.from, i: b.dataset.i != null ? +b.dataset.i : null, half: e.shiftKey });
  });
  X.addEventListener('change', (e) => { if (e.target.dataset.x === 'name') { const v = e.target.value.trim(); emit('ui:panel', { kind, act: 'name', k: v }); e.target.blur(); } });
  X.addEventListener('keydown', (e) => { if (e.target.dataset?.x === 'name') { if (e.key === 'Enter') e.target.blur(); if (e.key !== 'Escape') e.stopPropagation(); } });
  void camera;
  return { hud, floaters, open, close, refresh: (m) => { if (!kind) return; M = m; if (held) late = true; else render(); }, get kind() { return kind; }, el: X };
}
