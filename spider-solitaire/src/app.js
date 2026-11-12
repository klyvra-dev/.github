import * as E from './engine.js';
import { solve } from './solver.js';

const $ = s => document.querySelector(s);
const board = $('#board');
const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITSETS = E.SUIT_SETS;
const DIFF = { 1: '1 масть', 2: '2 масти', 4: '4 масти' };
const SAVE_KEY = 'spider.game.v1', STATS_KEY = 'spider.stats.v1', SOUND_KEY = 'spider.sound', SKIN_KEY = 'spider.skin';
const SKINS = [['night', 'Полночь'], ['emerald', 'Изумруд'], ['bordeaux', 'Бордо']];

let S = null;            // game state
let history = [];        // snapshots for undo
let els = [], pos = [];  // card elements and their placements, by id
let colSlots = [], foundSlots = [], stockSlot = null;
let G = { cw: 60, ch: 84, g: 6, ox: 0, colY: 100, H: 500 };
let busy = false, drag = null, hintList = null, hintIdx = 0, hintTimer = 0, interacted = false;

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
let stats = store.get(STATS_KEY) || {};
for (const n of [1, 2, 4]) stats[n] = Object.assign({ p: 0, w: 0, best: 0, time: 0, cur: 0, max: 0, minMoves: 0 }, stats[n]);
stats.daily = stats.daily || {};
let solvOn = store.get('spider.solv') !== false;
function dailyStreak() {
  let n = 0;
  const d = new Date();
  const key = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  if (!stats.daily[key(d)]) d.setDate(d.getDate() - 1);
  while (stats.daily[key(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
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
  return { v: 1, suits: S.suits, seed: S.seed, solvable: S.solvable, daily: S.daily, snap: snap(), hist: history.slice(-250),
    initial: S.initial, moves: S.moves, time: S.time, started: S.started, won: S.won };
}
function save() { store.set(SAVE_KEY, serialize()); }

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
    el.className = 'card' + (s === 1 || s === 3 ? ' red' : '') + (r === 1 ? ' ace' : '');
    el.dataset.id = id;
    const use = `<use href="#su${s}"/>`;
    const idx = cls => `<span class="idx${cls}">${R}<svg viewBox="0 0 100 100">${use}</svg></span>`;
    const mid = court
      ? `<span class="medal"><svg class="mp a" viewBox="0 0 100 100">${use}</svg><b>${R}</b><svg class="mp b" viewBox="0 0 100 100">${use}</svg></span>`
      : `<svg class="pip" viewBox="0 0 100 100">${use}</svg>`;
    el.innerHTML = `<div class="flip"><div class="face">${idx('')}${mid}${idx(' br')}</div><div class="back"></div></div>`;
    board.appendChild(el);
    els.push(el); pos.push({});
  }
}
function geometry() {
  const W = board.clientWidth || 800, H = board.clientHeight || 500;
  lastW = board.clientWidth; lastH = board.clientHeight;
  const g = Math.min(14, Math.max(3, W * .012));
  const cw = Math.max(20, Math.min((W - 9 * g) / 10, 124, H / 5.2));
  const ch = cw * 1.4;
  G = { W, H, g, cw, ch, ox: (W - (10 * cw + 9 * g)) / 2, colY: ch + Math.max(10, cw * .2) };
  board.style.fontSize = cw + 'px';
  board.classList.toggle('rich', cw >= 56);
  const put = (el, x, y) => { el.style.transform = `translate3d(${x}px,${y}px,0)`; };
  foundSlots.forEach((el, f) => put(el, G.ox + f * cw * .5, 0));
  put(stockSlot, G.ox + 9 * (cw + g), 0);
  colSlots.forEach((el, c) => put(el, G.ox + c * (cw + g), G.colY));
}
function layout(delay) {
  const { cw, ch, g, ox, colY, H } = G;
  const place = (id, x, y, z, up, where, c, i, locked) => {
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
    el.classList.toggle('locked', !!locked);
    pos[id] = { x, y, z, where, c, i };
  };
  S.stock.forEach((id, j) => place(id, ox + 9 * (cw + g) - Math.floor(j / 10) * cw * .16, 0, j + 1, false, 'stock'));
  S.found.forEach((run, f) => run.forEach(id => place(id, ox + f * cw * .5, 0, 100 + f * 14 + rankOf(id), true, 'found')));
  S.cols.forEach((col, c) => {
    const dn = ch * .11, upO = ch * .27;
    let need = 0;
    for (let i = 0; i < col.length - 1; i++) need += col[i].up ? upO : dn;
    const avail = H - colY - ch, f = need > avail && need > 0 ? Math.max(avail / need, .38) : 1;
    const m = col.length ? movableStart(col) : 0;
    let y = colY;
    col.forEach((k, i) => {
      place(k.id, ox + c * (cw + g), y, 10 + i, k.up, 'col', c, i, k.up && i < m);
      y += (k.up ? upO : dn) * f;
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
  $('#diffTag').textContent = DIFF[S.suits] + (S.daily ? ' · расклад дня' : (S.seed ? ' · № ' + S.seed : '') + (S.solvable ? ' · решаемый' : ''));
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
    else if (!S.stock.length && !legalMoves().length) toast('Ходов не осталось. Отмените ход или начните расклад заново.');
    return;
  }
  busy = true;
  S.cols[c].slice(-13).forEach(k => els[k.id].classList.add('gold'));
  setTimeout(() => {
    if (findComplete() !== c) { board.querySelectorAll('.gold').forEach(e => e.classList.remove('gold')); settle(); return; }
    const ids = E.collect(S, c);
    const order = new Map(ids.map((id, n) => [id, (12 - n) * 45]));
    layout(id => order.get(id));
    sfx.complete(); hud();
    const f = S.found.length - 1;
    setTimeout(() => { ids.forEach(id => els[id].classList.remove('gold')); popScore(f); }, 12 * 45 + 240);
    setTimeout(settle, 12 * 45 + 340);
  }, 430);
}
function popScore(f) {
  const x = G.ox + f * G.cw * .5 + G.cw / 2, y = G.ch * .45, p = document.createElement('div');
  p.className = 'pop'; p.textContent = '+100';
  p.style.left = x + 'px'; p.style.top = y + 'px';
  board.appendChild(p);
  setTimeout(() => p.remove(), 1300);
  const r = board.getBoundingClientRect();
  burst(r.left + x, r.top + G.ch / 2, 46);
}
function doMove(c, i, t) {
  if (busy || !canDrop(c, i, t)) return;
  history.push(snap());
  const run = E.applyMove(S, c, i, t);
  step(); layout(); sfx.move(); hud();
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
  history.push(snap());
  const dealt = E.dealRow(S), n = dealt.length, d = new Map(dealt.map((id, c) => [id, c * 60]));
  step(); busy = true;
  layout(id => d.get(id));
  sfx.deal(n); hud();
  setTimeout(settle, n * 60 + 300);
}
function undo() {
  if (busy || S.won || !history.length) return;
  clearHint();
  restore(history.pop());
  S.moves++; hintList = null;
  layout(); sfx.undo(); hud(); save();
}
function autoMove(c, i) {
  const list = legalMoves().filter(m => m.c === c && m.i === i).sort((a, b) => b.s - a.s);
  const ids = S.cols[c].slice(i).map(k => k.id);
  if (!list.length) { shake(ids); sfx.err(); return; }
  doMove(c, i, list[0].t);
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
  if (!hintList) { hintList = legalMoves().filter(m => m.s > 0).sort((a, b) => b.s - a.s); hintIdx = 0; }
  sfx.hint();
  const sp = $('#spider'); sp.classList.remove('bob'); void sp.getBoundingClientRect(); sp.classList.add('bob');
  setTimeout(() => sp.classList.remove('bob'), 720);
  if (hintList.length) { showHint(hintList[hintIdx++ % hintList.length]); return; }
  if (S.stock.length) {
    S.stock.slice(-10).forEach(id => els[id].classList.add('hint-src'));
    hintTimer = setTimeout(clearHint, 1900);
    toast(S.cols.some(c => !c.length) ? 'Займите пустой столбец и раздайте карты.' : 'Полезных ходов нет — раздайте карты из колоды.');
    return;
  }
  const any = legalMoves().sort((a, b) => b.s - a.s);
  if (any.length) showHint(any[0]);
  else toast('Ходов не осталось. Отмените ход или начните расклад заново.');
}
function restart() {
  if (busy || !S.initial) return;
  clearHint(); closeModals(); stopFx();
  restore(S.initial);
  history = []; S.moves = 0; S.time = 0; S.won = false; hintList = null;
  layout(); hud(); save();
  toast('Расклад начат заново.');
}
const dayKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const pause = ms => new Promise(r => setTimeout(r, ms));
let searching = false;
/* Picks the deal. In "solvable" mode it keeps drawing deal numbers until the solver wins one. */
async function startNew(suits, seed, daily) {
  if (searching) return;
  closeModals();
  let solvable = false;
  if (suits < 4 && (daily || (!seed && solvOn))) {
    searching = true;
    toast('Подбираю решаемый расклад…');
    await pause(40);
    const base = +dayKey().replace(/-/g, '') * 16, t0 = performance.now();
    for (let k = 0; k < 12; k++) {
      const cand = daily ? base + k : 1 + Math.floor(Math.random() * 999999);
      if (solve(E.newDeal(suits, cand), { playouts: suits === 1 ? 30 : 120, seed: cand })) { seed = cand; solvable = true; break; }
      if (!daily && performance.now() - t0 > 2500) break;
      await pause(0);
    }
    searching = false;
    if (!solvable) seed = daily ? base : 0;
  }
  newGame(suits, seed, { solvable, daily: daily ? dayKey() : '' });
  if (daily) toast('Расклад дня: один и тот же у всех игроков.');
  else if (solvable) toast('Этот расклад точно сходится.');
}
function newGame(suits, seed, extra) {
  closeModals(); clearHint(); stopFx();
  if (S && S.started && !S.won) { stats[S.suits].cur = 0; store.set(STATS_KEY, stats); }
  seed = seed > 0 ? seed : 1 + Math.floor(Math.random() * 999999);
  S = Object.assign(E.newDeal(suits, seed), { time: 0, started: false, won: false, solvable: false, daily: '' }, extra);
  S.initial = snap();
  history = []; hintList = null; lastScore = null;
  buildBoard(); geometry();
  // start every card on the stock pile, then deal row by row
  board.classList.add('noanim');
  const sx = G.ox + 9 * (G.cw + G.g);
  els.forEach((el, id) => { el.style.transform = `translate3d(${sx}px,0,0)`; pos[id] = { x: sx, y: 0 }; });
  void board.offsetWidth;
  board.classList.remove('noanim');
  const d = new Map();
  S.cols.forEach((col, c) => col.forEach((k, i) => d.set(k.id, (i * 10 + c) * 17)));
  busy = true;
  layout(id => d.get(id));
  sfx.deal(8); hud(); save();
  setTimeout(() => { busy = false; }, 54 * 17 + 350);
}
function loadGame(d) {
  if (!d || d.v !== 1 || !d.snap || !SUITSETS[d.suits]) return false;
  try {
    S = { suits: d.suits, seed: d.seed || 0, solvable: !!d.solvable, daily: d.daily || '', moves: d.moves | 0, time: d.time | 0, started: !!d.started, won: !!d.won, initial: d.initial };
    restore(d.snap);
    if (S.cols.length !== 10) return false;
    history = Array.isArray(d.hist) ? d.hist : [];
    buildBoard(); relayoutNow(); hud();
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
  if (S.daily) stats.daily[S.daily] = true;
  st.time = st.time ? Math.min(st.time, S.time) : S.time;
  store.set(STATS_KEY, stats); save(); hud();
  $('#wScore').textContent = sc; $('#wMoves').textContent = S.moves; $('#wTime').textContent = fmt(S.time);
  $('#wNote').textContent = (record ? 'Новый рекорд на этой сложности. ' : `Ваш рекорд — ${st.best}. `) + `Побед: ${st.w} из ${st.p}, серия: ${st.cur}.` + (S.daily ? ` Расклады дня подряд: ${dailyStreak()}.` : '');
  sfx.win(); confetti(); startFountain();
  setTimeout(() => { if (S.won) { $('#dlgWin').hidden = false; $('#btnWinNew').focus(); } }, calm() ? 700 : 2600);
}

/* ---------- dialogs ---------- */
function closeModals() { $('#dlgNew').hidden = true; $('#dlgWin').hidden = true; }
function openNew() {
  $('#dlgWin').hidden = true;
  const names = { 1: 'Одна масть', 2: 'Две масти', 4: 'Четыре масти' }, lvl = { 1: 'лёгкая', 2: 'средняя', 4: 'сложная' };
  $('#opts').innerHTML = [1, 2, 4].map(n => {
    const st = stats[n];
    const icons = SUITSETS[n].map(s => `<svg viewBox="0 0 100 100" style="fill:var(--${s % 2 ? 'red' : 'ink'})"><use href="#su${s}"/></svg>`).join('');
    const line = st.p ? `Побед ${st.w} из ${st.p} (${Math.round(st.w / st.p * 100)}%)` + (st.best ? ` · рекорд ${st.best} · ${fmt(st.time)}` : '') + (st.max > 1 ? ` · серия ${st.max}` : '') : 'Ещё не играли';
    return `<button class="opt" data-suits="${n}" id="opt${n}"><span class="suits">${icons}</span><strong>${names[n]} — ${lvl[n]}</strong><em>${line}</em></button>`;
  }).join('') + `<button class="opt" id="optDaily"><span class="suits"><svg viewBox="0 0 100 100" style="fill:var(--accent)"><use href="#su0"/></svg><svg viewBox="0 0 100 100" style="fill:var(--accent)"><use href="#su1"/></svg></span><strong>Расклад дня — две масти</strong><em>${stats.daily[dayKey()] ? 'Сегодня уже собран' : 'Один на всех, точно сходится'}${dailyStreak() ? ' · дней подряд: ' + dailyStreak() : ''}</em></button>`;
  $('#chkSolv').checked = solvOn;
  $('#seedIn').value = '';
  $('#dlgNew').hidden = false;
  $('#opt' + (S ? S.suits : 1)).focus();
}
$('#opts').addEventListener('click', e => { const b = e.target.closest('.opt'); if (!b) return;
  if (b.id === 'optDaily') startNew(2, 0, true);
  else startNew(+b.dataset.suits, parseInt($('#seedIn').value, 10) % 1000000 || 0, false);
});
$('#chkSolv').onchange = e => { solvOn = e.target.checked; store.set('spider.solv', solvOn); };
$('#btnCloseNew').onclick = closeModals;
$('#btnWinClose').onclick = closeModals;
$('#btnWinNew').onclick = openNew;
$('#btnNew').onclick = openNew;
$('#btnUndo').onclick = undo;
$('#btnHint').onclick = hint;
$('#btnRestart').onclick = restart;
const bs = $('#btnSound');
bs.setAttribute('aria-pressed', soundOn);
bs.onclick = () => { soundOn = !soundOn; bs.setAttribute('aria-pressed', soundOn); store.set(SOUND_KEY, soundOn); interacted = true; sfx.move(); };
let skin = store.get(SKIN_KEY) || 'night';
document.documentElement.dataset.skin = skin;
$('#btnSkin').onclick = () => {
  const n = (SKINS.findIndex(k => k[0] === skin) + 1) % SKINS.length;
  skin = SKINS[n][0];
  document.documentElement.dataset.skin = skin; store.set(SKIN_KEY, skin);
  toast('Стол: ' + SKINS[n][1]);
};
document.querySelectorAll('.modal').forEach(m => m.addEventListener('pointerdown', e => { if (e.target === m) closeModals(); }));

/* ---------- pointer ---------- */
board.addEventListener('pointerdown', e => {
  interacted = true;
  if (e.button > 0 || busy || drag || S.won || searching) return;
  const el = e.target.closest('.card');
  if (!el) return;
  const p = pos[+el.dataset.id];
  if (p.where === 'stock') { deal(); return; }
  if (p.where !== 'col') return;
  const col = S.cols[p.c];
  if (!col[p.i].up) return;
  clearHint();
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
    for (let t = 0; t < 10; t++) if (canDrop(drag.c, drag.i, t)) {
      const tc = S.cols[t];
      (tc.length ? els[tc[tc.length - 1].id] : colSlots[t]).classList.add('can');
    }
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
  board.querySelectorAll('.can,.target').forEach(x => x.classList.remove('can', 'target'));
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
  if (!$('#dlgNew').hidden || !$('#dlgWin').hidden || e.altKey) return;
  if (e.code === 'KeyZ') { e.preventDefault(); undo(); }
  else if (e.ctrlKey || e.metaKey) return;
  else if (e.code === 'KeyH') hint();
  else if (e.code === 'KeyD') deal();
  else if (e.code === 'KeyN') openNew();
});

/* ---------- timer, resize ---------- */
setInterval(() => {
  if (!S || !S.started || S.won || document.hidden) return;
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
  const W = innerWidth, H = innerHeight, colors = ['#f1b94b', '#f7f2e6', '#c22f3b', '#1d7377', '#8fa4e8'];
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
  if (loadGame(hot) || loadGame(store.get(SAVE_KEY))) return;
  // first visit: a one-suit deal the solver has already won, so the first game is fair
  let seed = 0, ok = false;
  for (let k = 0; k < 6 && !ok; k++) { seed = 1 + Math.floor(Math.random() * 999999); ok = !!solve(E.newDeal(1, seed), { playouts: 30, seed }); }
  newGame(1, seed, { solvable: ok });
}
try { window.claude?.hot?.snapshot?.(() => ({ game: serialize() })); } catch (e) {}
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
if (location.hash === '#debug') window.__spider = { startNew, get searching() { return searching; }, get S() { return S; }, win, get busy() { return busy; }, legalMoves, doMove, deal, undo, hint };
