// Randomised playout solver. It cannot prove a deal is lost, but a playout that wins proves the deal is
// winnable, which is all "solvable deal" mode needs.
import { clone, legalMoves, applyMove, canDeal, dealRow, findComplete, collect, isWon, rng } from './engine.js';

function playout(start, rand, maxSteps) {
  const g = clone(start), path = [];
  let idle = 0, last = null;
  for (let step = 0; step < maxSteps; step++) {
    for (let c = findComplete(g); c >= 0; c = findComplete(g)) { collect(g, c); idle = 0; }
    if (isWon(g)) return path;
    let moves = legalMoves(g);
    if (last) moves = moves.filter(m => !(m.c === last.t && m.t === last.c));   // never undo the last move
    const hasEmpty = g.cols.some(c => !c.length);
    let best = null, bs = -Infinity;
    for (const m of moves) {
      const v = m.s + rand() * 24;
      if (v > bs) { bs = v; best = m; }
    }
    const useful = best && (best.reveals || best.empties || best.same);
    if (best && (useful ? best.s > 0 : best.s > 0 && idle < 6)) {
      idle = useful ? 0 : idle + 1;
    } else if (g.stock.length) {
      if (hasEmpty && !canDeal(g)) {            // fill the gap with the cheapest card, then deal
        if (!best) return null;
      } else { dealRow(g); path.push('deal'); idle = 0; last = null; continue; }
    } else if (!best || idle > 14) return null;
    else idle++;
    applyMove(g, best.c, best.i, best.t);
    path.push([best.c, best.i, best.t]);
    last = best;
  }
  return null;
}

/** Tries up to `playouts` random games. Returns the winning move list, or null if none was found. */
export function solve(deal, { playouts = 40, maxSteps = 900, seed = 1 } = {}) {
  const rand = rng(seed);
  for (let n = 0; n < playouts; n++) {
    const path = playout(deal, rand, maxSteps);
    if (path) return path;
  }
  return null;
}
