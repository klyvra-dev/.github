import * as E from './engine.js';
import { solve } from './solver.js';
import * as M from './meta.js';

const $ = s => document.querySelector(s);
const board = $('#board');
const COURT = {   // J: shield, Q: tiara, K: crown
  11: '<path fill-rule="evenodd" d="M50 4C62 12 74 15 88 15V46C88 68 72 82 50 91 28 82 12 68 12 46V15C26 15 38 12 50 4ZM50 34 24 52V66L50 48 76 66V52Z"/>',
  12: '<path d="M17 68Q15 46 10 36L31 50 38 26 50 46 62 26 69 50 90 36Q85 46 83 68Z"/><circle cx="10" cy="29" r="6"/><circle cx="38" cy="18" r="6"/><circle cx="62" cy="18" r="6"/><circle cx="90" cy="29" r="6"/><rect x="17" y="74" width="66" height="11" rx="5"/>',
  13: '<path d="M18 68 9 26 33 45 50 18 67 45 91 26 82 68Z"/><path d="M46 2h8v6h6v7h-6v7h-8v-7h-6V8h6Z"/><rect x="16" y="74" width="68" height="12" rx="3"/>'
};
const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITSETS = E.SUIT_SETS;
const DIFF = { 1: '1 масть', 2: '2 масти', 4: '4 масти' };
const SAVE_KEY = 'spider.game.v1', STATS_KEY = 'spider.stats.v1', SOUND_KEY = 'spider.sound', SKIN_KEY = 'spider.skin', PROFILE_KEY = 'spider.profile.v1', PARK_KEY = 'spider.parked.v1';

let S = null;            // game state
let history = [];        // snapshots for undo
let els = [], pos = [];  // card elements and their placements, by id
let colSlots = [], foundSlots = [], stockSlot = null;
let G = { cw: 60, ch: 84, g: 6, ox: 0, colY: 100, H: 500 };
let plan = null;         // winning moves from the current position, when the solver knows them
let busy = false, auto = false, drag = null, hintList = null, hintIdx = 0, hintTimer = 0, interacted = false;

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
let stats = store.get(STATS_KEY) || {};
for (const n of [1, 2, 4]) stats[n] = Object.assign({ p: 0, w: 0, best: 0, time: 0, cur: 0, max: 0, minMoves: 0 }, stats[n]);
stats.daily = stats.daily || {};
let solvOn = store.get('spider.solv') !== false;
const keyOf = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
const dayKey = () => keyOf(new Date());
function dailyStreak() {
  let n = 0;
  const d = new Date();
  if (stats.daily[keyOf(d)] !== true) d.setDate(d.getDate() - 1);
  while (stats.daily[keyOf(d)] === true) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
const profile = M.normalize(store.get(PROFILE_KEY));
if (!store.get(PROFILE_KEY) && store.get(SKIN_KEY)) profile.table = store.get(SKIN_KEY);
const saveProfile = () => store.set(PROFILE_KEY, profile);
/* Reports a game event to the progression layer and announces what it earned mid-game. */
function emit(ev) {
  const r = M.applyEvent(profile, { ...ev, day: dayKey() });
  saveProfile();
  if (ev.type !== 'win') {
    if (r.levelUp) toast(`Новый уровень: ${r.levelUp}!`);
    else if (r.goals.length) toast(`Цель выполнена: ${r.goals[0]} · +${M.XP.goal} XP`);
  }
  return r;
}
const buzz = p => { try { if (soundOn && navigator.vibrate) navigator.vibrate(p); } catch (e) {} };
let soundOn = store.get(SOUND_KEY) !== false;

const rankOf = E.rankOf;
const suitOf = id => E.suitOf(S, id);
const score = () => E.score(S);
const fmt = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

/* ---------- sound ---------- */
let ac = null;
function blip(f, dur, vol, at, f2, type) {
  if (!soundOn || !interacted) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime + (at || 0), o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'triangle';
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + .02);
  } catch (e) {}
}
let noiseBuf = null;
function flick(at, vol) {
  if (!soundOn || !interacted) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    if (!noiseBuf) {
      noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * .07), ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    }
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = .6; g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(ac.destination);
    src.start(ac.currentTime + (at || 0));
  } catch (e) {}
}
const sfx = {
  move: () => { flick(0, .55); blip(170, .07, .05, 0, 100, 'sine'); },
  join: n => blip(262 * Math.pow(2, [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28][Math.min(12, n)] / 12), .2, .07, .05, 0, 'sine'),   // climbs a scale as the run grows
  undo: () => blip(250, .08, .07, 0, 390),
  err: () => blip(150, .13, .09, 0, 90, 'sine'),
  deal: n => { for (let i = 0; i < n; i++) flick(i * .06, .42); },
  hint: () => blip(880, .12, .05, 0, 1100, 'sine'),
  complete: () => [523, 659, 784, 1047].forEach((f, i) => blip(f, .16, .08, i * .09, 0, 'sine')),
  win: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => blip(f, .24, .09, i * .13, 0, 'sine'))
};

/* ---------- state (rules live in engine.js) ---------- */
const snap = () => E.snapshot(S);
const restore = sn => E.restore(S, sn);
const isRun = (col, i) => E.isRun(S, col, i);
const movableStart = col => E.movableStart(S, col);
const canDrop = (c, i, t) => E.canDrop(S, c, i, t);
const legalMoves = () => E.legalMoves(S);
const findComplete = () => E.findComplete(S);
function serialize() {
  return { v: 1, ontime: S.ontime, suits: S.suits, seed: S.seed, solvable: S.solvable, daily: S.daily, journey: S.journey, hints: S.hints, undos: S.undos, snap: snap(), hist: history.slice(-250),
    initial: S.initial, moves: S.moves, time: S.time, started: S.started, won: S.won };
}
function save() { store.set(SAVE_KEY, serialize()); }

/* One unfinished game is kept per mode, so opening the daily deal never costs you a journey level. */
const kindOf = g => (g.journey ? 'journey' : g.daily ? 'daily' : 'free');
const parked = store.get(PARK_KEY) || {};
const saveParked = () => store.set(PARK_KEY, parked);
function drop(g) { if (g && g.started && !g.won) { stats[g.suits].cur = 0; store.set(STATS_KEY, stats); } }
function park() {
  if (!S || !S.started || S.won) return;
  parked[kindOf(S)] = { ...serialize(), hist: history.slice(-80) };
  saveParked();
}
/* The unfinished game for a mode, whether it is on the table or set aside. */
function unfinished(kind, id) {
  const ok = g => g && g.started && !g.won && kindOf(g) === kind && (id === undefined || g[kind] === id);
  return ok(S) ? 'table' : ok(parked[kind]) ? 'parked' : '';
}
function resumeGame(kind, id) {
  const where = unfinished(kind, id);
  if (!where) return false;
  closeModals();
  if (where === 'parked') {
    const g = parked[kind];
    clearHint(); stopFx(); park();
    if (kindOf(S) !== kind) delete parked[kind];
    if (!loadGame(g)) return false;
    saveParked(); save();
  }
  showHome(false);
  return true;
}

/* ---------- elements ---------- */
function buildBoard() {
  board.querySelectorAll('.card,.slot').forEach(e => e.remove());
  const mk = cls => { const d = document.createElement('div'); d.className = cls; board.appendChild(d); return d; };
  foundSlots = Array.from({ length: 8 }, () => mk('slot found'));
  stockSlot = mk('slot');
  colSlots = Array.from({ length: 10 }, () => mk('slot'));
  els = []; pos = [];
  for (let id = 0; id < 104; id++) {
    const s = suitOf(id), r = rankOf(id), R = RANKS[r], court = r > 10;
    const el = document.createElement('div');
    el.className = 'card' + (s === 1 || s === 3 ? ' red' : '') + (r === 1 ? ' ace' : '') + ' s' + s;
    el.dataset.id = id;
    const use = `<use href="#su${s}"/>`;
    const idx = cls => `<span class="idx${cls}">${R}<svg viewBox="0 0 100 100">${use}</svg></span>`;
    const mid = court
      ? `<span class="medal"><svg viewBox="0 0 100 92">${COURT[r]}</svg></span>`
      : `<svg class="pip" viewBox="0 0 100 100">${use}</svg>`;
    el.innerHTML = `<div class="flip"><div class="face">${idx('')}${mid}${idx(' br')}</div><div class="back"></div></div>`;
    board.appendChild(el);
    els.push(el); pos.push({});
  }
}
/* Two arrangements. Normally the foundations and the stock sit above the columns; on a phone held sideways,
   where height is scarce, they move to the left and right of them. Narrow boards get taller cards and wider
   strips so that ranks stay readable. */
function geometry() {
  const W = board.clientWidth || 800, H = board.clientHeight || 500;
  lastW = board.clientWidth; lastH = board.clientHeight;
  const side = H < 400 && W > H * 1.5, n = side ? 12 : 10;
  const g = Math.min(14, Math.max(3, W * .012));
  const cw = Math.max(20, Math.min((W - (n - 1) * g) / n, 124, side ? H / 4 : H / 5.2));
  const small = cw < 56, ch = Math.round(cw * (small && !side ? 1.5 : 1.4));
  const left = (W - (n * cw + (n - 1) * g)) / 2, ox = side ? left + cw + g : left;
  G = { W, H, g, cw, ch, ox, side, small, colY: side ? 0 : ch + Math.max(10, cw * .2),
    found: f => (side ? [left, f * ch * .3] : [ox + f * cw * .5, 0]),
    stock: j => (side ? [left + 11 * (cw + g), j * ch * .22] : [ox + 9 * (cw + g) - j * cw * .16, 0]) };
  board.style.fontSize = cw + 'px';
  board.style.setProperty('--ch', ch + 'px');
  board.classList.toggle('rich', !small);
  const put = (el, x, y) => { el.style.transform = `translate3d(${x}px,${y}px,0)`; };
  foundSlots.forEach((el, f) => put(el, ...G.found(f)));
  put(stockSlot, ...G.stock(0));
  colSlots.forEach((el, c) => put(el, G.ox + c * (cw + g), G.colY));
}
/* Strip heights for one column: face-down cards give way first, face-up ones only when that is not enough. */
function strips(col) {
  const { ch, cw, colY, H, small } = G;
  let up = 0, dn = 0;
  for (let i = 0; i < col.length - 1; i++) col[i].up ? up++ : dn++;
  const avail = H - colY - ch - 2, U = small ? cw * .62 : ch * .27, D = ch * .12;
  if (up * U + dn * D <= avail) return [U, D];
  const d = dn ? Math.max(ch * .05, Math.min(D, (avail - up * U) / dn)) : D;
  return [up ? Math.max(4, Math.min(U, (avail - dn * d) / up)) : U, d];
}
function layout(delay) {
  const { cw, g, ox, colY } = G;
  const place = (id, x, y, z, up, where, c, i) => {
    const el = els[id], p = pos[id], d = delay ? (delay(id) || 0) : 0;
    el.style.setProperty('--d', d + 'ms');
    if (p.x !== undefined && (p.x !== x || p.y !== y)) {
      el.style.zIndex = 1000 + z; el._fly = true;
      clearTimeout(el._zt);
      el._zt = setTimeout(() => { el._fly = false; el.style.zIndex = pos[id].z; }, d + 330);
    } else if (!el._fly) el.style.zIndex = z;
    el.style.transform = `translate3d(${x}px,${y}px,0)`;
    if (p.x !== undefined && el.classList.contains('up') !== up && !board.classList.contains('noanim')) {
      el.classList.add('turn'); clearTimeout(el._tt);
      el._tt = setTimeout(() => el.classList.remove('turn'), d + 320);
    }
    el.classList.toggle('up', up);
    // cards buried in a pile cast no shadow, otherwise fifty of them add up to a black rim
    el.classList.toggle('deep', where === 'stock' ? S.stock.indexOf(id) % 10 !== 9 : where === 'found' && rankOf(id) !== 13);
    pos[id] = { x, y, z, where, c, i };
  };
  S.stock.forEach((id, j) => place(id, ...G.stock(Math.floor(j / 10)), j + 1, false, 'stock'));
  S.found.forEach((run, f) => run.forEach(id => place(id, ...G.found(f), 100 + f * 14 + rankOf(id), true, 'found')));
  S.cols.forEach((col, c) => {
    const [upO, dnO] = strips(col);
    let y = colY;
    col.forEach((k, i) => {
      place(k.id, ox + c * (cw + g), y, 10 + i, k.up, 'col', c, i);
      y += k.up ? upO : dnO;
    });
  });
}
function relayoutNow() {
  board.classList.add('noanim');
  geometry(); layout();
  void board.offsetWidth;
  board.classList.remove('noanim');
}

/* ---------- HUD ---------- */
let lastScore = null;
function hud() {
  const sc = score(), el = $('#score');
  el.textContent = sc;
  if (lastScore !== null && sc > lastScore) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  lastScore = sc;
  $('#moves').textContent = S.moves;
  $('#time').textContent = fmt(S.time);
  $('#deals').textContent = Math.ceil(S.stock.length / 10);
  $('#btnDeal').disabled = !S.stock.length || S.won;
  document.querySelectorAll('#runs i').forEach((dot, n) => dot.classList.toggle('on', n < S.found.length));
  $('#runs').setAttribute('aria-label', `Собрано рядов: ${S.found.length} из 8`);
  $('#diffTag').textContent = S.journey ? `Путь · уровень ${S.journey} · ${DIFF[S.suits]}`
    : DIFF[S.suits] + (S.daily ? ' · расклад дня' : (S.seed ? ' · № ' + S.seed : '') + (S.solvable ? ' · решаемый' : ''));
  $('#btnUndo').disabled = !history.length || S.won;
  $('#btnHint').disabled = S.won;
}
let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
function shake(ids) {
  ids.forEach(id => { const el = els[id]; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); });
}
/* Marks the plan as one move further along, or drops it when the player went another way. */
function follow(move) {
  const p = plan && plan[0];
  plan = p && (move === 'deal' ? p === 'deal' : p[0] === move[0] && p[1] === move[1] && p[2] === move[2]) ? plan.slice(1) : null;
}
const tries = { 1: 60, 2: 200, 4: 60 };
function findPlan(budget = 220) {
  if (!plan) plan = solve(S, { playouts: tries[S.suits] * 3, seed: S.moves + 1, budget });
  return plan;
}
function clearHint() {
  clearTimeout(hintTimer);
  board.querySelectorAll('.hint-src,.hint-dst').forEach(e => e.classList.remove('hint-src', 'hint-dst'));
}

/* ---------- actions ---------- */
function step() {
  hintList = null;
  if (!S.started) { S.started = true; stats[S.suits].p++; store.set(STATS_KEY, stats); }
}
function settle() {
  const c = findComplete();
  if (c < 0) {
    busy = false; save(); hud();
    if (S.found.length === 8) win();
    else if (!S.stock.length && !legalMoves().length) openStuck(true);
    else offerAuto();
    return;
  }
  busy = true;
  S.cols[c].slice(-13).forEach(k => els[k.id].classList.add('gold'));
  const quick = auto ? .45 : 1;
  setTimeout(() => {
    if (findComplete() !== c) { board.querySelectorAll('.gold').forEach(e => e.classList.remove('gold')); settle(); return; }
    const ids = E.collect(S, c);
    emit({ type: 'run' }); buzz([12, 40, 12]);
    const order = new Map(ids.map((id, n) => [id, (12 - n) * 45 * quick]));
    layout(id => order.get(id));
    sfx.complete(); hud();
    const f = S.found.length - 1;
    setTimeout(() => { ids.forEach(id => els[id].classList.remove('gold')); popScore(f); }, 12 * 45 * quick + 240);
    setTimeout(settle, 12 * 45 * quick + 340);
  }, 430 * quick);
}
function popScore(f) {
  const [fx, fy] = G.found(f), x = fx + G.cw / 2, y = fy + G.ch * .45, p = document.createElement('div');
  p.className = 'pop'; p.textContent = '+100';
  p.style.left = x + 'px'; p.style.top = y + 'px';
  board.appendChild(p);
  setTimeout(() => p.remove(), 1300);
  const r = board.getBoundingClientRect();
  burst(r.left + x, r.top + fy + G.ch / 2, 46);
}
function doMove(c, i, t) {
  if (busy || !canDrop(c, i, t)) return;
  history.push(snap()); follow([c, i, t]);
  const hidden = i > 0 && !S.cols[c][i - 1].up;
  const run = E.applyMove(S, c, i, t);
  step(); layout(); sfx.move(); buzz(8); hud();
  const tc = S.cols[t], at = tc.length - run.length, top = movableStart(tc);
  if (top < at) sfx.join(tc.length - top - 1);   // the run joined its own suit
  emit({ type: 'move' });
  if (hidden) emit({ type: 'reveal' });
  run.forEach(k => { const el = els[k.id]; el.classList.remove('land'); void el.offsetWidth; el.classList.add('land'); });
  settle();
}
function deal() {
  if (busy || S.won) return;
  clearHint();
  if (!S.stock.length) { toast('Колода закончилась.'); return; }
  if (!E.canDeal(S)) {
    toast('Сначала заполните пустые столбцы.'); sfx.err(); shake(S.stock.slice(-10)); return;
  }
  history.push(snap()); follow('deal');
  const dealt = E.dealRow(S), n = dealt.length, d = new Map(dealt.map((id, c) => [id, c * 60]));
  step(); busy = true; emit({ type: 'move' });
  layout(id => d.get(id));
  sfx.deal(n); hud();
  setTimeout(settle, n * 60 + 300);
}
function undo() {
  if (busy || S.won || !history.length) return;
  clearHint();
  restore(history.pop());
  S.moves++; S.undos++; hintList = null; plan = null;
  layout(); sfx.undo(); hud(); save(); offerAuto();
}
/* Tap: the best move for the tapped card. If that card has none, the nearest card of the same run that has. */
function autoMove(c, i) {
  const all = legalMoves().filter(m => m.c === c).sort((a, b) => Math.abs(a.i - i) - Math.abs(b.i - i) || b.s - a.s);
  if (!all.length) { shake(S.cols[c].slice(i).map(k => k.id)); sfx.err(); return; }
  doMove(c, all[0].i, all[0].t);
}
function showHint(m) {
  S.cols[m.c].slice(m.i).forEach(k => els[k.id].classList.add('hint-src'));
  const tc = S.cols[m.t];
  (tc.length ? els[tc[tc.length - 1].id] : colSlots[m.t]).classList.add('hint-dst');
  hintTimer = setTimeout(clearHint, 1900);
}
function hint() {
  if (busy || S.won) return;
  clearHint();
  const best = findPlan();
  if (best && best.length) {   // a move from a line that is known to win
    sfx.hint(); S.hints++; bob();
    if (best[0] !== 'deal') { const [c, i, t] = best[0]; showHint({ c, i, t }); return; }
    S.stock.slice(-10).forEach(id => els[id].classList.add('hint-src'));
    hintTimer = setTimeout(clearHint, 1900);
    toast('Пора раздать карты из колоды.');
    return;
  }
  if (!hintList) { hintList = legalMoves().filter(m => m.s > 0).sort((a, b) => b.s - a.s); hintIdx = 0; }
  sfx.hint(); S.hints++; bob();
  if (hintList.length) { showHint(hintList[hintIdx++ % hintList.length]); return; }
  if (S.stock.length) {
    S.stock.slice(-10).forEach(id => els[id].classList.add('hint-src'));
    hintTimer = setTimeout(clearHint, 1900);
    toast(S.cols.some(c => !c.length) ? 'Займите пустой столбец и раздайте карты.' : 'Полезных ходов нет — раздайте карты из колоды.');
    return;
  }
  openStuck(!legalMoves().length);
}
function bob() {
  const sp = $('#spider'); sp.classList.remove('bob'); void sp.getBoundingClientRect(); sp.classList.add('bob');
  setTimeout(() => sp.classList.remove('bob'), 720);
}

/* ---------- finishing, and getting out of a dead end ---------- */
/* Once every card is face up and the stock is gone the rest is routine: offer to play it out. */
let offerTimer = 0;
function offerAuto() {
  clearTimeout(offerTimer);
  $('#btnAuto').hidden = true;
  if (S.won || auto || S.stock.length || S.cols.some(c => c.some(k => !k.up))) return;
  offerTimer = setTimeout(() => { if (!busy && !drag && !S.won && !auto && findPlan(90)) $('#btnAuto').hidden = false; }, 350);
}
async function finish() {
  if (busy || auto || !findPlan()) return;
  const game = S;
  auto = true; $('#btnAuto').hidden = true; clearHint();
  while (auto && S === game && !S.won && plan && plan.length) {
    if (busy) { await pause(40); continue; }
    const m = plan[0];
    if (m === 'deal') deal(); else doMove(...m);
    await pause(calm() ? 30 : 150);
  }
  auto = false;
  if (S === game && !S.won) offerAuto();
}
/* Looks back through the game for the latest position the solver can still win. */
let looking = false;
async function rescue() {
  if (busy || looking) return;
  looking = true;
  const game = S, before = history.length, t0 = performance.now();
  $('#stuckT').textContent = 'Ищу выход…'; $('#stuckP').textContent = 'Просматриваю сделанные ходы.';
  $('#btnRescue').disabled = true;
  const at = sn => E.restore({ suits: S.suits, seed: S.seed, moves: 0 }, sn);
  let hit = -1, path = null, gap = 1;
  for (let n = before; n >= 0 && performance.now() - t0 < 6000; n -= gap, gap = Math.min(6, gap + 1)) {
    await pause(0);
    path = solve(at(n === before ? snap() : history[n]), { playouts: tries[S.suits], seed: n + 7, budget: 160 });
    if (path) { hit = n; break; }
  }
  if (!path && S.solvable && S.initial) { path = solve(at(S.initial), { playouts: 400, seed: S.seed, budget: 1500 }); if (path) hit = -2; }
  looking = false; $('#btnRescue').disabled = false;
  if (S !== game || history.length !== before) return;
  if (!path) {
    $('#stuckT').textContent = 'Выход не нашёлся';
    $('#stuckP').textContent = S.suits === 4 ? 'На четырёх мастях я не умею проверять расклады до конца. Отмените несколько ходов или начните заново.' : 'Проверил сделанные ходы и не нашёл победы. Попробуйте начать расклад заново.';
    $('#btnRescue').hidden = true;
    return;
  }
  closeModals(); clearHint();
  if (hit === before) { plan = path; toast('Отсюда ещё можно выиграть. Подсказка покажет путь.'); return; }
  const back = hit < 0 ? before : before - hit;
  restore(hit < 0 ? S.initial : history[hit]);
  history = hit < 0 ? [] : history.slice(0, hit);
  S.moves++; S.undos += back; hintList = null; plan = path;
  layout(); sfx.undo(); hud(); save();
  toast(`Ходов назад: ${back}. Отсюда партия сходится.`);
}
function openStuck(dead) {
  $('#stuckT').textContent = dead ? 'Ходов не осталось' : 'Похоже на тупик';
  $('#stuckP').textContent = 'Могу вернуть партию к последнему месту, откуда ещё можно выиграть.';
  $('#btnRescue').hidden = false; $('#btnRescue').disabled = false;
  $('#btnStuckUndo').disabled = !history.length;
  $('#dlgStuck').hidden = false;
}
$('#btnAuto').onclick = finish;
$('#btnRescue').onclick = rescue;
$('#btnStuckUndo').onclick = () => { closeModals(); undo(); };
$('#btnStuckRestart').onclick = restart;

function restart() {
  if (busy || !S.initial) return;
  clearHint(); closeModals(); stopFx();
  restore(S.initial);
  history = []; S.moves = 0; S.time = 0; S.won = false; S.hints = 0; S.undos = 0; hintList = null; plan = null; auto = false;
  layout(); hud(); save(); offerAuto();
  toast('Расклад начат заново.');
}
const pause = ms => new Promise(r => setTimeout(r, ms));
let searching = false;
/* Picks the deal. Daily and journey deals are fixed numbers everyone shares; in "solvable" mode a free game
   keeps drawing numbers until the solver wins one. */
async function startNew(suits, seed, mode = {}) {
  if (searching) return;
  closeModals(); showHome(false); auto = false;
  const fixed = mode.daily ? +mode.daily.replace(/-/g, '') * 16 : mode.journey ? M.journeySeedBase(mode.journey) : 0;
  let solvable = false;
  if (suits < 4 && (fixed || (!seed && solvOn))) {
    searching = true;
    toast('Подбираю решаемый расклад…');
    await pause(40);
    const t0 = performance.now();
    for (let k = 0; k < 12; k++) {
      const cand = fixed ? fixed + k : 1 + Math.floor(Math.random() * 999999);
      if (solve(E.newDeal(suits, cand), { playouts: suits === 1 ? 30 : 120, seed: cand })) { seed = cand; solvable = true; break; }
      if (!fixed && performance.now() - t0 > 2500) break;
      await pause(0);
    }
    searching = false;
    if (!solvable) seed = fixed || 0;
  }
  newGame(suits, seed, { solvable, daily: mode.daily || '', ontime: mode.daily === dayKey(), journey: mode.journey || 0 });
  if (mode.journey) toast(`Путь · уровень ${mode.journey}`);
  else if (mode.daily) toast('Расклад дня: один и тот же у всех.');
  else if (solvable) toast('Этот расклад точно сходится.');
  if (!profile.seenHelp && !profile.c.wins) openHelp();
}
function newGame(suits, seed, extra) {
  closeModals(); clearHint(); stopFx();
  // the game on the table is set aside when the new one is of another mode, and given up when it is the same
  const kind = extra && extra.journey ? 'journey' : extra && extra.daily ? 'daily' : 'free';
  if (S && S.started && !S.won) { if (kindOf(S) === kind) drop(S); else park(); }
  if (parked[kind]) { drop(parked[kind]); delete parked[kind]; saveParked(); }
  seed = seed > 0 ? seed : 1 + Math.floor(Math.random() * 999999);
  S = Object.assign(E.newDeal(suits, seed), { time: 0, started: false, won: false, solvable: false, daily: '', journey: 0, hints: 0, undos: 0 }, extra);
  S.initial = snap();
  history = []; hintList = null; plan = null; lastScore = null;
  $('#btnAuto').hidden = true;
  buildBoard(); geometry();
  // start every card on the stock pile, then deal row by row
  board.classList.add('noanim');
  const [sx, sy] = G.stock(0);
  els.forEach((el, id) => { el.style.transform = `translate3d(${sx}px,${sy}px,0)`; pos[id] = { x: sx, y: sy }; });
  void board.offsetWidth;
  board.classList.remove('noanim');
  const d = new Map();
  S.cols.forEach((col, c) => col.forEach((k, i) => d.set(k.id, (i * 10 + c) * 13)));
  busy = true;
  layout(id => d.get(id));
  sfx.deal(8); hud(); save();
  setTimeout(() => { busy = false; }, 54 * 13 + 350);
}
function loadGame(d) {
  if (!d || d.v !== 1 || !d.snap || !SUITSETS[d.suits]) return false;
  try {
    S = { suits: d.suits, seed: d.seed || 0, solvable: !!d.solvable, daily: d.daily || '', ontime: !!d.ontime, journey: d.journey | 0, hints: d.hints | 0, undos: d.undos | 0, moves: d.moves | 0, time: d.time | 0, started: !!d.started, won: !!d.won, initial: d.initial };
    restore(d.snap);
    if (S.cols.length !== 10) return false;
    history = Array.isArray(d.hist) ? d.hist : [];
    plan = null; hintList = null; lastScore = null; auto = false;
    buildBoard(); relayoutNow(); hud(); offerAuto();
    return true;
  } catch (e) { return false; }
}
function win() {
  S.won = true;
  const st = stats[S.suits], sc = score();
  const record = sc > st.best;
  st.w++; st.best = Math.max(st.best, sc);
  st.cur++; st.max = Math.max(st.max, st.cur);
  st.minMoves = st.minMoves ? Math.min(st.minMoves, S.moves) : S.moves;
  const freshDaily = !!S.daily && !stats.daily[S.daily] && (S.ontime || S.daily === dayKey());   // the bonus is paid once
  if (S.daily && stats.daily[S.daily] !== true) stats.daily[S.daily] = freshDaily || 'late';
  $('#btnAuto').hidden = true;
  st.time = st.time ? Math.min(st.time, S.time) : S.time;
  store.set(STATS_KEY, stats); save(); hud();
  const lvBefore = M.levelOf(profile.xp);
  const r = emit({ type: 'win', suits: S.suits, time: S.time, hints: S.hints, undos: S.undos, daily: freshDaily, dailyStreak: dailyStreak(), journey: S.journey });
  const lv = M.levelOf(profile.xp);
  $('#dlgWinT').textContent = S.journey ? `Уровень ${S.journey} пройден!` : S.daily ? 'Расклад дня собран!' : 'Пасьянс сошёлся!';
  $('#wStars').hidden = !S.journey;
  $('#wStars').innerHTML = [1, 2, 3].map(n => `<i class="${n <= r.stars ? 'on' : ''}" style="animation-delay:${n * .18}s">★</i>`).join('');
  $('#wScore').textContent = sc; $('#wMoves').textContent = S.moves; $('#wTime').textContent = fmt(S.time);
  $('#wXp').textContent = `+${r.xp} XP`;
  $('#wLevel').textContent = `Уровень ${lv.level}`;
  const bar = $('#wBar');
  bar.style.transition = 'none';
  bar.style.width = (r.levelUp ? 0 : lvBefore.into / lvBefore.need * 100) + '%';
  const rewards = [
    ...(r.levelUp ? [`Новый уровень: ${r.levelUp}`] : []),
    ...r.unlocked.map(u => `Открыто: ${u}`),
    ...r.goals.map(g => `Цель дня: ${g}`),
    ...r.achievements.map(a => `Награда: ${a}`),
    ...(record ? ['Новый рекорд на этой сложности'] : [])
  ];
  $('#wRewards').innerHTML = rewards.map(t => `<li>${t}</li>`).join('');
  $('#wRewards').hidden = !rewards.length;
  $('#wNote').textContent = `Побед: ${st.w} из ${st.p}, серия: ${st.cur}.` + (S.daily ? ` Расклады дня подряд: ${dailyStreak()}.` : '');
  $('#btnWinNew').textContent = S.journey ? `Уровень ${profile.journey.level}` : 'Ещё партию';
  sfx.win(); buzz([20, 60, 20, 60, 40]); confetti(); startFountain();
  setTimeout(() => {
    if (!S.won) return;
    $('#dlgWin').hidden = false; $('#btnWinNew').focus();
    setTimeout(() => { bar.style.transition = ''; bar.style.width = lv.into / lv.need * 100 + '%'; }, 80);
  }, calm() ? 700 : 2600);
}

/* ---------- dialogs ---------- */
function closeModals() { document.querySelectorAll('.modal').forEach(m => { m.hidden = true; }); }
function openNew() {
  $('#dlgWin').hidden = true;
  const names = { 1: 'Одна масть', 2: 'Две масти', 4: 'Четыре масти' }, lvl = { 1: 'Лёгкая', 2: 'Средняя', 4: 'Сложная' };
  $('#btnFreeResume').hidden = unfinished('free') !== 'parked';
  $('#opts').innerHTML = [1, 2, 4].map(n => {
    const st = stats[n];
    const icons = SUITSETS[n].map(s => `<svg viewBox="0 0 100 100" style="fill:var(--${s % 2 ? 'red' : 'ink'})"><use href="#su${s}"/></svg>`).join('');
    const line = st.p ? `побед ${st.w} из ${st.p} (${Math.round(st.w / st.p * 100)}%)` + (st.best ? ` · рекорд ${st.best} · ${fmt(st.time)}` : '') + (st.max > 1 ? ` · серия ${st.max}` : '') : 'ещё не играли';
    return `<button class="opt" data-suits="${n}" id="opt${n}"><span class="suits">${icons}</span><strong>${names[n]}</strong><em>${lvl[n]} · ${line}</em></button>`;
  }).join('');
  $('#chkSolv').checked = solvOn;
  $('#seedIn').value = '';
  $('#dlgNew').hidden = false;
  $('#opt' + (S ? S.suits : 1)).focus();
}
$('#opts').addEventListener('click', e => { const b = e.target.closest('.opt'); if (!b) return;
  startNew(+b.dataset.suits, parseInt($('#seedIn').value, 10) % 1000000 || 0);
});
$('#chkSolv').onchange = e => { solvOn = e.target.checked; store.set('spider.solv', solvOn); };
$('#btnCloseNew').onclick = closeModals;
$('#btnFreeResume').onclick = () => resumeGame('free');
$('#btnWinClose').onclick = () => { closeModals(); showHome(true); };
$('#btnWinNew').onclick = () => {
  if (S.journey) startNew(M.journeySuits(profile.journey.level), 0, { journey: profile.journey.level });
  else startNew(S.suits, 0);
};
$('#btnNew').onclick = openNew;
$('#btnUndo').onclick = undo;
$('#btnHint').onclick = hint;
$('#btnDeal').onclick = deal;
$('#btnRestart').onclick = restart;
$('#btnMenu').onclick = () => {
  if (busy || drag) return;
  auto = false;
  $('#menuInfo').textContent = $('#diffTag').textContent;
  $('#btnRestart').disabled = !S.moves && !history.length;
  $('#btnCheck').disabled = S.won;
  $('#dlgMenu').hidden = false;
};
$('#btnCheck').onclick = () => { closeModals(); openStuck(false); rescue(); };
$('#btnHelp').onclick = () => { closeModals(); openHelp(); };
$('#chkFour').checked = !!profile.four;
$('#chkFour').onchange = e => { profile.four = e.target.checked; saveProfile(); applyLook(); };
const bs = $('#btnSound');
bs.setAttribute('aria-pressed', soundOn);
bs.onclick = () => { soundOn = !soundOn; bs.setAttribute('aria-pressed', soundOn); store.set(SOUND_KEY, soundOn); interacted = true; sfx.move(); };

/* ---------- look: table and card back ---------- */
function applyLook() {
  const back = M.BACKS.find(b => b.id === profile.back) || M.BACKS[0];
  document.documentElement.dataset.skin = profile.table;
  document.documentElement.classList.toggle('four', !!profile.four);
  document.documentElement.style.setProperty('--back', back.a);
  document.documentElement.style.setProperty('--back-deep', back.b);
}
applyLook();
function openCollection() {
  const lv = M.levelOf(profile.xp).level;
  const item = (kind, u, cur) => `<button class="swatch k-${kind}${u.id === cur ? ' sel' : ''}" data-kind="${kind}" data-id="${u.id}" ${u.level > lv ? 'disabled' : ''}>` +
    `<i style="background:linear-gradient(150deg,${kind === 'table' ? u.b : u.a},${kind === 'table' ? u.a : u.b})"></i><span>${u.name}</span><em>${u.level > lv ? 'Уровень ' + u.level : u.id === cur ? 'Выбрано' : 'Открыто'}</em></button>`;
  $('#colBacks').innerHTML = M.BACKS.map(u => item('back', u, profile.back)).join('');
  $('#colTables').innerHTML = M.TABLES.map(u => item('table', u, profile.table)).join('');
  $('#dlgCol').hidden = false;
}
$('#dlgCol').addEventListener('click', e => {
  const b = e.target.closest('.swatch');
  if (!b) return;
  profile[b.dataset.kind] = b.dataset.id;
  saveProfile(); applyLook(); openCollection();
});
function openAch() {
  $('#achList').innerHTML = M.ACHIEVEMENTS.map(a => `<li class="${profile.ach[a.id] ? 'on' : ''}"><i>${profile.ach[a.id] ? '★' : '☆'}</i><div><strong>${a.name}</strong><span>${a.text}</span></div></li>`).join('');
  $('#dlgAch').hidden = false;
}
$('#btnSkin').onclick = () => { closeModals(); openCollection(); };
const mini = (r, s, cls = '') => `<b class="mini s${s} ${cls}">${r}<svg viewBox="0 0 100 100"><use href="#su${s}"/></svg></b>`;
function openHelp() {
  profile.seenHelp = true; saveProfile();
  const rules = [
    [mini('8', 0) + mini('7', 1), 'Кладите карту на другую, старше на одну. Масть не важна.'],
    [mini('8', 0) + mini('7', 0) + mini('6', 0), 'Переносить стопкой можно только карты одной масти подряд.'],
    [mini('K', 0) + mini('Q', 0) + mini('…', 0, 'gap') + mini('A', 0), 'Ряд от короля до туза одной масти уходит со стола. Нужно собрать восемь.'],
    ['<b class="mini hole"></b>' + mini('5', 1), 'В пустой столбец ложится что угодно. Он нужен, чтобы разбирать завалы.'],
    ['<b class="mini bk"></b><b class="mini bk"></b>', 'Нет хороших ходов — раздайте ещё ряд. Пустых столбцов при этом быть не должно.']
  ];
  $('#helpList').innerHTML = rules.map(([pic, t]) => `<li><span class="pics" aria-hidden="true">${pic}</span><p>${t}</p></li>`).join('');
  $('#dlgHelp').hidden = false;
}
function openStats() {
  const names = { 1: '1 масть', 2: '2 масти', 4: '4 масти' };
  const rows = [['Партий', st => st.p], ['Побед', st => st.w], ['Доля побед', st => (st.p ? Math.round(st.w / st.p * 100) + '%' : '—')], ['Рекорд', st => st.best || '—'],
    ['Лучшее время', st => (st.time ? fmt(st.time) : '—')], ['Меньше всего ходов', st => st.minMoves || '—'], ['Лучшая серия', st => st.max]];
  $('#statTable').innerHTML = `<tr><th></th>${[1, 2, 4].map(n => `<th scope="col">${names[n]}</th>`).join('')}</tr>` +
    rows.map(([t, f]) => `<tr><th scope="row">${t}</th>${[1, 2, 4].map(n => `<td>${f(stats[n])}</td>`).join('')}</tr>`).join('');
  $('#dlgStats').hidden = false;
}
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = closeModals; });

/* ---------- installing to the phone (only on the hosted copy, see index.html) ---------- */
const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const canInstall = () => !!window.spiderInstall && !installed() && (!!window.spiderInstall.prompt || isApple || /Android/.test(navigator.userAgent));
async function install() {
  const p = window.spiderInstall.prompt;
  if (p) {   // Chrome and friends: the system dialog
    window.spiderInstall.prompt = null;
    p.prompt();
    await p.userChoice.catch(() => {});
    renderHome();
    return;
  }
  const share = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg>';
  $('#installSteps').innerHTML = (isApple
    ? [`Нажмите «Поделиться» ${share} в Safari. Если значка не видно, он в меню «…».`, 'Выберите «На экран “Домой”». Возможно, список нужно пролистать.', 'Нажмите «Добавить».']
    : ['Откройте меню браузера: три точки вверху справа.', 'Выберите «Установить приложение» или «Добавить на главный экран».', 'Подтвердите установку.']).map(t => `<li><span>${t}</span></li>`).join('');
  $('#dlgInstall').hidden = false;
}
addEventListener('spider:install', () => { if (!$('#home').hidden) renderHome(); });
addEventListener('appinstalled', () => { if (window.spiderInstall) window.spiderInstall.prompt = null; toast('Игра установлена.'); if (!$('#home').hidden) renderHome(); });
// ask the browser not to clear the saved progress when it runs short of space
if (window.spiderInstall && installed()) navigator.storage?.persist?.().catch(() => {});

/* ---------- home screen ---------- */
const modeName = () => (S.journey ? `Путь · уровень ${S.journey}` : S.daily ? 'Расклад дня' : 'Свободная игра');
function showHome(on) {
  const h = $('#home');
  h.hidden = !on;
  if (on) renderHome();
  if (on) h.scrollTop = 0;
}
function renderHome() {
  const lv = M.levelOf(profile.xp), jl = profile.journey.level, today = dayKey();
  const goals = M.ensureGoals(profile, today);
  const stars = Object.values(profile.journey.stars).reduce((a, b) => a + b, 0);
  const now = new Date(), dow = (now.getDay() + 6) % 7;
  const week = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((nm, i) => {
    const d = new Date(now); d.setDate(now.getDate() - dow + i);
    const done = stats.daily[keyOf(d)];
    return `<button class="day${done ? ' done' : ''}${i === dow ? ' today' : ''}" data-act="daily" data-day="${keyOf(d)}" ${i > dow ? 'disabled' : ''} aria-label="Расклад за ${nm}, ${d.getDate()}${done ? ', собран' : ''}"><span>${nm}</span><i>${done ? '✓' : d.getDate()}</i></button>`;
  }).join('');
  const first = Math.max(1, jl - 40), count = jl + 5 - first, STEP = 66, yOf = k => (k % 2 ? 58 : 38), xOf = k => STEP * (k + .5);
  // the journey is a thread of web: two strands sagging between the nodes, tied together
  let web = '';
  for (let k = 0; k < count - 1; k++) {
    const x = xOf(k), x2 = xOf(k + 1), mx = (x + x2) / 2, my = (yOf(k) + yOf(k + 1)) / 2;
    web += `M${x} ${yOf(k)}Q${mx} ${my + 14} ${x2} ${yOf(k + 1)}M${x} ${yOf(k)}Q${mx} ${my - 22} ${x2} ${yOf(k + 1)}M${mx} ${my - 11}V${my + 7}M${mx - 13} ${my - 8 - (k % 2 ? -5 : 5)}V${my + 5 - (k % 2 ? -4 : 4)}M${mx + 13} ${my - 8 + (k % 2 ? -5 : 5)}V${my + 5 + (k % 2 ? -4 : 4)}`;
  }
  const path = `<div class="path" id="path"><div style="width:${count * STEP}px"><svg class="strands" width="${count * STEP}" height="100" aria-hidden="true"><path d="${web}"/></svg>` +
    Array.from({ length: count }, (_, k) => first + k).map((n, k) => {
      const st = profile.journey.stars[n] || 0, cls = n < jl ? ' done' : n === jl ? ' cur' : '';
      return `<button class="node${cls}" style="left:${xOf(k)}px;top:${yOf(k)}px" data-act="journey" data-n="${n}" ${n > jl ? 'disabled' : ''} aria-label="Уровень ${n}${n < jl ? ', звёзд: ' + st : ''}"><b>${n}</b>` +
        (n < jl ? `<span>${'★'.repeat(st)}<u>${'★'.repeat(3 - st)}</u></span>` : n === jl ? '<svg class="guide" viewBox="0 0 40 60" aria-hidden="true"><use href="#spiderling"/></svg>' : '') + '</button>';
    }).join('') + '</div></div>';
  const jGo = unfinished('journey', jl), dGo = unfinished('daily', today), away = unfinished('free') === 'parked';
  const got = Object.keys(profile.ach).length, streak = dailyStreak();
  $('#homeBody').innerHTML = `
    <header class="home-top">
      <span class="logo" aria-hidden="true"><svg viewBox="0 0 100 100"><use href="#su0"/></svg></span>
      <div class="home-name"><strong>Паук</strong><span>Уровень ${lv.level} · ${lv.into} из ${lv.need} XP</span></div>
      <div class="lvl" aria-hidden="true">${lv.level}</div>
    </header>
    <div class="xp" role="img" aria-label="До следующего уровня: ${lv.need - lv.into} XP"><i style="width:${lv.into / lv.need * 100}%"></i></div>
    ${S && S.started && !S.won ? `<button class="panel resume" data-act="resume"><div><strong>Продолжить партию</strong><span>${modeName()} · ходов: ${S.moves} · ${fmt(S.time)}</span></div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>` : ''}
    ${canInstall() ? '<button class="panel resume plain" data-act="install"><div><strong>Установить на телефон</strong><span>Своя иконка, весь экран, без интернета</span></div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg></button>' : ''}
    <section class="panel hero">
      <div class="panel-head"><h2>Путь</h2><span>★ ${stars}</span></div>
      ${path}
      <p>Уровень ${jl}: ${M.journeySuits(jl) === 1 ? 'одна масть' : 'две масти'}. Каждый расклад точно сходится.</p>
      <button class="accent big" data-act="journey">${jGo ? 'Продолжить' : 'Играть'} уровень ${jl}</button>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Расклад дня</h2><span>${streak ? 'Дней подряд: ' + streak : 'Один на всех'}</span></div>
      <div class="week">${week}</div>
      <button class="big" data-act="daily">${dGo ? 'Продолжить' : stats.daily[today] ? 'Собран · сыграть ещё раз' : 'Играть · +' + (M.XP.win[2] + M.XP.daily) + ' XP'}</button>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Цели дня</h2><span>+${M.XP.goal} XP за каждую</span></div>
      <ul class="goals">${goals.map(g => `<li class="${g.got >= g.need ? 'done' : ''}"><div><span>${g.text}</span><b>${g.got >= g.need ? '✓' : g.got + ' / ' + g.need}</b></div><div class="xp"><i style="width:${g.got / g.need * 100}%"></i></div></li>`).join('')}</ul>
    </section>
    <div class="tiles">
      <button data-act="free"><strong>Свободная игра</strong><span>${away ? 'Есть начатая партия' : '1, 2 или 4 масти'}</span></button>
      <button data-act="collection"><strong>Коллекция</strong><span>Столы и рубашки</span></button>
      <button data-act="ach"><strong>Награды</strong><span>${got} из ${M.ACHIEVEMENTS.length}</span></button>
      <button data-act="stats"><strong>Статистика</strong><span>Победы и рекорды</span></button>
    </div>`;
  const strip = $('#path');
  strip.scrollLeft = xOf(jl - first) - strip.clientWidth / 2;
}
$('#homeBody').addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  interacted = true;
  const act = b.dataset.act, jl = profile.journey.level;
  if (act === 'resume') showHome(false);
  else if (act === 'journey') { const n = +b.dataset.n || jl; if (!resumeGame('journey', n)) startNew(M.journeySuits(n), 0, { journey: n }); }
  else if (act === 'daily') { const d = b.dataset.day || dayKey(); if (!resumeGame('daily', d)) startNew(2, 0, { daily: d }); }
  else if (act === 'free') openNew();
  else if (act === 'collection') openCollection();
  else if (act === 'ach') openAch();
  else if (act === 'stats') openStats();
  else if (act === 'install') install();
});
$('#btnHome').onclick = () => { if (!busy && !drag) { auto = false; save(); showHome(true); } };
document.querySelectorAll('.modal').forEach(m => m.addEventListener('pointerdown', e => { if (e.target === m) closeModals(); }));

/* ---------- pointer ---------- */
/* The card under the pointer, forgiving near misses in the gaps and just below a column. */
function pick(e) {
  const el = e.target.closest('.card');
  if (el) return +el.dataset.id;
  const r = board.getBoundingClientRect(), y = e.clientY - r.top;
  const c = Math.floor((e.clientX - r.left - G.ox + G.g / 2) / (G.cw + G.g)), col = S.cols[c];
  if (!col || !col.length || y < G.colY) return -1;
  const last = col[col.length - 1].id;
  if (y > pos[last].y + G.ch + 14) return -1;
  let hit = -1;
  for (const k of col) if (pos[k.id].y <= y) hit = k.id;
  return hit;
}
board.addEventListener('pointerdown', e => {
  interacted = true;
  if (e.button > 0 || busy || drag || S.won || searching) return;
  if (auto) { auto = false; return; }   // a touch stops the automatic finish
  const id = pick(e);
  if (id < 0) return;
  const p = { ...pos[id] };
  if (p.where === 'stock') { deal(); return; }
  if (p.where !== 'col') return;
  const col = S.cols[p.c];
  if (!col[p.i].up) return;
  clearHint();
  const m = movableStart(col);
  if (e.pointerType === 'touch' && p.i === m - 1) p.i = m;   // a finger one strip too high still takes the run
  const ids = col.slice(p.i).map(k => k.id);
  if (!isRun(col, p.i)) { shake(ids); sfx.err(); return; }
  drag = { c: p.c, i: p.i, ids, sx: e.clientX, sy: e.clientY, moved: false, over: -1, pid: e.pointerId, base: ids.map(id => ({ x: pos[id].x, y: pos[id].y })) };
  try { board.setPointerCapture(e.pointerId); } catch (err) {}
});
function markTarget(t) {
  board.querySelectorAll('.target').forEach(x => x.classList.remove('target'));
  if (t < 0) return;
  const tc = S.cols[t];
  (tc.length ? els[tc[tc.length - 1].id] : colSlots[t]).classList.add('target');
}
board.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  if (!drag.moved) {
    if (Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    // keep the picked-up cards stacked in column order, above everything else
    drag.ids.forEach((id, n) => { const el = els[id]; clearTimeout(el._zt); el._fly = false; el.classList.add('drag'); el.style.zIndex = 5000 + n; });
  }
  drag.ids.forEach((id, n) => { els[id].style.transform = `translate3d(${drag.base[n].x + dx}px,${drag.base[n].y + dy}px,0)`; });
  const cx = drag.base[0].x + dx + G.cw / 2;
  let t = -1, bd = (G.cw + G.g) * .95;   // snap to the nearest column that accepts the run
  for (let k = 0; k < 10; k++) {
    const dist = Math.abs(G.ox + k * (G.cw + G.g) + G.cw / 2 - cx);
    if (dist < bd && canDrop(drag.c, drag.i, k)) { bd = dist; t = k; }
  }
  if (t !== drag.over) { drag.over = t; markTarget(t); }
});
function endDrag(e, cancel) {
  if (!drag || (e && e.pointerId !== drag.pid)) return;
  const d = drag; drag = null;
  board.querySelectorAll('.target').forEach(x => x.classList.remove('target'));
  d.ids.forEach(id => els[id].classList.remove('drag'));
  if (cancel) { layout(); return; }
  if (!d.moved) { autoMove(d.c, d.i); return; }
  d.ids.forEach(id => { pos[id].x = NaN; });   // force a glide from where the cards were dropped
  if (d.over >= 0) doMove(d.c, d.i, d.over); else layout();
}
board.addEventListener('pointerup', e => endDrag(e, false));
board.addEventListener('pointercancel', e => endDrag(e, true));
board.addEventListener('contextmenu', e => e.preventDefault());

document.addEventListener('keydown', e => {
  interacted = true;
  if (e.key === 'Escape') { closeModals(); return; }
  if (!$('#home').hidden || document.querySelector('.modal:not([hidden])') || e.altKey) return;
  if (e.code === 'KeyZ') { e.preventDefault(); undo(); }
  else if (e.ctrlKey || e.metaKey) return;
  else if (e.code === 'KeyH') hint();
  else if (e.code === 'KeyD') deal();
  else if (e.code === 'KeyN') openNew();
});

/* ---------- timer, resize ---------- */
setInterval(() => {
  if (!S || !S.started || S.won || document.hidden || !$('#home').hidden) return;
  S.time++;
  $('#time').textContent = fmt(S.time);
  if (S.time % 10 === 0) save();
}, 1000);
let lastW = 0, lastH = 0, rzRaf = 0;
function onResize() {
  cancelAnimationFrame(rzRaf);
  rzRaf = requestAnimationFrame(() => {
    const w = board.clientWidth, h = board.clientHeight;
    if (!S || !els.length || drag || fountain || busy || (Math.abs(w - lastW) < 2 && Math.abs(h - lastH) < 2)) return;
    relayoutNow();
  });
}
if (window.ResizeObserver) new ResizeObserver(onResize).observe(board);
else window.addEventListener('resize', () => { if (S && !drag) relayoutNow(); });

/* ---------- effects: sparks, confetti, card fountain ---------- */
let fxRaf = 0, parts = [], fountain = null;
const calm = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
function fxLoop() {
  const cv = $('#fx'), ctx = cv.getContext('2d');
  if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
  ctx.clearRect(0, 0, cv.width, cv.height);
  parts = parts.filter(p => p.life > 0 && p.y < cv.height + 30);
  for (const p of parts) {
    p.x += p.vx; p.y += p.vy; p.vy += p.g; p.r += p.vr; p.life -= p.decay;
    ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, p.life)); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c;
    if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, 6.29); ctx.fill(); } else ctx.fillRect(-p.s / 2, -p.s * .32, p.s, p.s * .64);
    ctx.restore();
  }
  fxRaf = parts.length ? requestAnimationFrame(fxLoop) : 0;
}
function kick() { if (!fxRaf) fxRaf = requestAnimationFrame(fxLoop); }
function burst(x, y, n) {
  if (calm()) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = 1.5 + Math.random() * 5;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, g: .13, r: 0, vr: 0, s: 2.5 + Math.random() * 4,
      c: Math.random() < .7 ? '#f6c555' : '#fff6dc', round: true, life: 1, decay: .016 + Math.random() * .02 });
  }
  kick();
}
function confetti() {
  if (calm()) return;
  const W = innerWidth, H = innerHeight, colors = ['#ffc247', '#f1f3fa', '#e23d50', '#2fbf9b', '#6673f2'];
  for (let i = 0; i < 170; i++) parts.push({
    x: Math.random() * W, y: -20 - Math.random() * H * .6, vx: (Math.random() - .5) * 2.4, vy: 2 + Math.random() * 3.5, g: .025,
    r: Math.random() * 6.28, vr: (Math.random() - .5) * .3, s: 5 + Math.random() * 7, c: colors[Math.floor(Math.random() * colors.length)], round: false, life: 99, decay: 0
  });
  kick();
}
/* On a win every card leaps off its pile, bounces along the table and leaves; then the piles settle back. */
function startFountain() {
  if (calm()) return;
  const { cw, ch, H, W } = G, k = cw / 90, now = performance.now(), items = [];
  let n = 0;
  for (let r = 13; r >= 1; r--) S.found.forEach(run => {
    const id = run.find(x => rankOf(x) === r);
    if (id === undefined) return;
    const dir = Math.random() < .5 ? -1 : 1;
    items.push({ id, x: pos[id].x, y: pos[id].y, vx: dir * (3 + Math.random() * 5) * k, vy: -(3 + Math.random() * 8) * k,
      rot: 0, vr: (Math.random() - .5) * 9, t0: now + (n++) * 34, on: false, done: false });
  });
  const g = .45 * k, floor = H - ch;
  fountain = { raf: 0 };
  const tick = t => {
    let alive = false;
    for (const it of items) {
      if (it.done) continue;
      alive = true;
      if (t < it.t0) continue;
      const el = els[it.id];
      if (!it.on) { it.on = true; el.classList.add('fly'); }
      it.vy += g; it.x += it.vx; it.y += it.vy; it.rot += it.vr;
      if (it.y > floor) { it.y = floor; it.vy *= -.76; }
      if (it.x < -cw * 1.6 || it.x > W + cw * .6) { it.done = true; el.style.visibility = 'hidden'; continue; }
      el.style.transform = `translate3d(${it.x}px,${it.y}px,0) rotate(${it.rot}deg)`;
    }
    if (!fountain) return;
    if (alive) fountain.raf = requestAnimationFrame(tick); else endFountain(true);
  };
  fountain.raf = requestAnimationFrame(tick);
}
function endFountain(back) {
  if (!fountain) return;
  cancelAnimationFrame(fountain.raf); fountain = null;
  els.forEach((el, id) => { el.classList.remove('fly'); el.style.visibility = ''; pos[id].x = NaN; });
  if (back && S) { geometry(); layout(); }
}
function stopFx() {
  cancelAnimationFrame(fxRaf); fxRaf = 0; parts = [];
  const cv = $('#fx'); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  endFountain(false);
}

/* ---------- corner web ---------- */
(() => {
  const n = 7, pt = (a, r) => [100 - Math.cos(a) * r, Math.sin(a) * r];
  let d = '';
  for (let k = 0; k < n; k++) { const [x, y] = pt(k / (n - 1) * Math.PI / 2, 104); d += `M100 0L${x.toFixed(1)} ${y.toFixed(1)}`; }
  for (const r of [16, 30, 46, 63, 81, 99]) for (let k = 0; k < n - 1; k++) {
    const a0 = k / (n - 1) * Math.PI / 2, a1 = (k + 1) / (n - 1) * Math.PI / 2;
    const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r), [cx, cy] = pt((a0 + a1) / 2, r * .86);
    d += `M${x0.toFixed(1)} ${y0.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  $('#web').innerHTML = `<path d="${d}"/>`;
})();

/* ---------- boot ---------- */
function start(data) {
  const hot = (data && data.game) || (window.claude && window.claude.hot && window.claude.hot.data && window.claude.hot.data.game);
  if (loadGame(hot)) return;
  if (loadGame(store.get(SAVE_KEY))) { showHome(true); return; }
  // first visit: a one-suit deal the solver has already won, so the first game is fair
  let seed = 0, ok = false;
  for (let k = 0; k < 6 && !ok; k++) { seed = 1 + Math.floor(Math.random() * 999999); ok = !!solve(E.newDeal(1, seed), { playouts: 30, seed }); }
  newGame(1, seed, { solvable: ok });
  showHome(true);
}
try { window.claude?.hot?.snapshot?.(() => ({ game: serialize() })); } catch (e) {}
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
if (location.hash === '#debug') window.__spider = { startNew, profile, showHome, get searching() { return searching; }, get S() { return S; }, get plan() { return plan; }, get history() { return history; }, get auto() { return auto; }, loadGame, serialize, layout, findPlan, finish, rescue, openStuck, resumeGame, win, get busy() { return busy; }, legalMoves, doMove, deal, undo, hint };
