import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { solve } from '../src/solver.js';

function play(g, path) {
  for (const m of path) {
    if (m === 'deal') { assert.ok(E.canDeal(g)); E.dealRow(g); }
    else { assert.ok(E.isRun(g, g.cols[m[0]], m[1]) && E.canDrop(g, m[0], m[1], m[2])); E.applyMove(g, m[0], m[1], m[2]); }
    for (let c = E.findComplete(g); c >= 0; c = E.findComplete(g)) E.collect(g, c);
  }
  return g;
}

test('a found path is legal move by move and wins, for one and two suits', () => {
  let won = 0;
  for (const suits of [1, 2]) for (let seed = 1; seed <= 8; seed++) {
    const path = solve(E.newDeal(suits, seed), { playouts: 60, seed });
    if (!path) continue;
    won++;
    assert.ok(E.isWon(play(E.newDeal(suits, seed), path)));
  }
  assert.ok(won >= 8);
});

test('solving works from the middle of a game', () => {
  let seed = 1, path;
  while (!(path = solve(E.newDeal(1, seed), { seed }))) seed++;
  const mid = play(E.newDeal(1, seed), path.slice(0, path.length >> 1));
  const rest = solve(mid, { playouts: 200, seed: 5 });
  assert.ok(rest);
  assert.ok(E.isWon(play(mid, rest)));
});

test('a spent time budget gives up instead of hanging', () => {
  const t0 = Date.now();
  assert.equal(solve(E.newDeal(4, 1), { playouts: 1e6, budget: 60 }), null);
  assert.ok(Date.now() - t0 < 2000);
});
