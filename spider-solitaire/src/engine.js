// Pure Spider Solitaire rules. No DOM here, so the same code runs in the browser, in tests and in the solver.
// A game is { suits, seed, cols: [[{ id, up }]], stock: [id], found: [[id]], moves }.
// Card ids run 0..103: rank = id % 13 + 1, suit = the deck the id falls in, folded onto the suits in play.

export const SUIT_SETS = { 1: [0], 2: [0, 1], 4: [0, 1, 2, 3] }; // 0 spades, 1 hearts, 2 clubs, 3 diamonds
export const COLS = 10;

export const rankOf = id => id % 13 + 1;
export const suitOf = (g, id) => SUIT_SETS[g.suits][Math.floor(id / 13) % g.suits];

/** Small seeded generator (mulberry32) so a deal number always gives the same cards. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function newDeal(suits, seed) {
  const rand = rng(seed * 7 + suits);
  const deck = Array.from({ length: 104 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const cols = [];
  for (let c = 0; c < COLS; c++) {
    const n = c < 4 ? 6 : 5;
    cols.push(deck.splice(0, n).map((id, i) => ({ id, up: i === n - 1 })));
  }
  return { suits, seed, cols, stock: deck, found: [], moves: 0 };
}

export const snapshot = g => ({
  cols: g.cols.map(c => c.map(k => k.id * 2 + (k.up ? 1 : 0))),
  stock: g.stock.slice(),
  found: g.found.map(r => r.slice())
});
export function restore(g, sn) {
  g.cols = sn.cols.map(c => c.map(v => ({ id: v >> 1, up: !!(v & 1) })));
  g.stock = sn.stock.slice();
  g.found = sn.found.map(r => r.slice());
  return g;
}
export const clone = g => restore({ suits: g.suits, seed: g.seed, moves: g.moves }, snapshot(g));

export const score = g => Math.max(0, 500 + 100 * g.found.length - g.moves);
export const isWon = g => g.found.length === 8;

/** True when col[i..] is face up, one suit and strictly descending: the only thing that may be picked up. */
export function isRun(g, col, i) {
  if (!col[i] || !col[i].up) return false;
  for (let j = i; j < col.length - 1; j++) {
    const a = col[j].id, b = col[j + 1].id;
    if (suitOf(g, a) !== suitOf(g, b) || rankOf(a) !== rankOf(b) + 1) return false;
  }
  return true;
}
/** Index where the movable run at the bottom of a column starts. */
export function movableStart(g, col) {
  let i = col.length - 1;
  while (i > 0 && col[i - 1].up && suitOf(g, col[i - 1].id) === suitOf(g, col[i].id) && rankOf(col[i - 1].id) === rankOf(col[i].id) + 1) i--;
  return Math.max(i, 0);
}
export function canDrop(g, c, i, t) {
  if (t === c || t < 0 || t >= COLS || !g.cols[c][i]) return false;
  const tc = g.cols[t];
  return !tc.length || rankOf(tc[tc.length - 1].id) === rankOf(g.cols[c][i].id) + 1;
}

/**
 * Every legal move with a usefulness score. Joining a suit beats a mixed stack, revealing a hidden card or
 * emptying a column is a bonus, splitting a run is a cost. Moving a whole column to an empty one is left out.
 */
export function legalMoves(g) {
  const out = [];
  for (let c = 0; c < COLS; c++) {
    const col = g.cols[c];
    if (!col.length) continue;
    const m = movableStart(g, col);
    for (let i = m; i < col.length; i++) {
      const id = col[i].id, r = rankOf(id), su = suitOf(g, id), above = i > 0 ? col[i - 1] : null;
      const reveals = !!above && !above.up, empties = i === 0;
      const chained = !!above && above.up && rankOf(above.id) === r + 1;
      const breaks = chained && suitOf(g, above.id) === su;
      let emptySeen = false;
      for (let t = 0; t < COLS; t++) {
        if (t === c) continue;
        const tc = g.cols[t];
        let s, same = false;
        if (!tc.length) {
          if (empties || emptySeen) continue;
          emptySeen = true;
          s = 4 + (reveals ? 40 : 0) - (breaks ? 50 : 0) - (chained && !breaks ? 10 : 0) + (i === m ? 2 : 0);
        } else {
          const top = tc[tc.length - 1];
          if (rankOf(top.id) !== r + 1) continue;
          if (suitOf(g, top.id) === su) {
            same = true;
            const tl = tc.length - movableStart(g, tc);
            s = 100 + (tl + col.length - i) * 3;
            if (breaks && tl <= i - m) s -= 130;
          } else {
            s = 18;
            if (breaks) s -= 60; else if (chained) s -= 30;
          }
          if (reveals) s += 40;
          if (empties) s += 35;
        }
        out.push({ c, i, t, s, reveals, empties, same });
      }
    }
  }
  return out;
}

/** Moves the run and turns over the card it uncovered. Returns the moved cards. */
export function applyMove(g, c, i, t) {
  const src = g.cols[c], run = src.splice(i);
  g.cols[t].push(...run);
  if (src.length && !src[src.length - 1].up) src[src.length - 1].up = true;
  g.moves++;
  return run;
}
export const tableCount = g => g.cols.reduce((n, c) => n + c.length, 0);
/** Classic rule: every column must hold a card before the stock deals (unless too few cards remain). */
export const canDeal = g => g.stock.length > 0 && !(tableCount(g) >= COLS && g.cols.some(c => !c.length));
export function dealRow(g) {
  const ids = [];
  for (let c = 0; c < COLS && g.stock.length; c++) {
    const id = g.stock.pop();
    g.cols[c].push({ id, up: true });
    ids.push(id);
  }
  g.moves++;
  return ids;
}
/** Column holding a finished King-to-Ace run at its bottom, or -1. */
export function findComplete(g) {
  for (let c = 0; c < COLS; c++) {
    const col = g.cols[c], i = col.length - 13;
    if (i >= 0 && rankOf(col[i].id) === 13 && isRun(g, col, i)) return c;
  }
  return -1;
}
export function collect(g, c) {
  const col = g.cols[c], ids = col.splice(col.length - 13).map(k => k.id);
  g.found.push(ids);
  if (col.length && !col[col.length - 1].up) col[col.length - 1].up = true;
  return ids;
}
