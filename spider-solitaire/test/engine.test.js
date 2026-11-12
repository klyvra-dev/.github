import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { solve } from '../src/solver.js';

const card = (rank, deck = 0, up = true) => ({ id: deck * 13 + rank - 1, up });
const empty = suits => ({ suits, seed: 0, cols: Array.from({ length: 10 }, () => []), stock: [], found: [], moves: 0 });

test('a deal has 54 cards on the table, 50 in the stock and every card once', () => {
  for (const suits of [1, 2, 4]) {
    const g = E.newDeal(suits, 42);
    assert.deepEqual(g.cols.map(c => c.length), [6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
    assert.equal(g.stock.length, 50);
    const ids = [...g.cols.flat().map(k => k.id), ...g.stock].sort((a, b) => a - b);
    assert.deepEqual(ids, Array.from({ length: 104 }, (_, i) => i));
    for (const col of g.cols) assert.deepEqual(col.map(k => k.up), col.map((_, i) => i === col.length - 1));
  }
});

test('the same deal number always gives the same cards, another number gives others', () => {
  assert.deepEqual(E.snapshot(E.newDeal(2, 777)), E.snapshot(E.newDeal(2, 777)));
  assert.notDeepEqual(E.snapshot(E.newDeal(2, 777)), E.snapshot(E.newDeal(2, 778)));
});

test('suits fold onto the difficulty: one suit is all spades, four suits has all four', () => {
  const ids = Array.from({ length: 104 }, (_, i) => i);
  assert.deepEqual([...new Set(ids.map(id => E.suitOf({ suits: 1 }, id)))], [0]);
  assert.deepEqual([...new Set(ids.map(id => E.suitOf({ suits: 2 }, id)))].sort(), [0, 1]);
  assert.deepEqual([...new Set(ids.map(id => E.suitOf({ suits: 4 }, id)))].sort(), [0, 1, 2, 3]);
});

test('only a same-suit descending run can be picked up', () => {
  const g = empty(4);
  g.cols[0] = [card(9, 0), card(8, 0), card(7, 1), card(6, 1)];   // 9♠ 8♠ 7♥ 6♥
  assert.equal(E.movableStart(g, g.cols[0]), 2);
  assert.ok(E.isRun(g, g.cols[0], 2));
  assert.ok(!E.isRun(g, g.cols[0], 1));
  g.cols[0][2].up = false;
  assert.ok(!E.isRun(g, g.cols[0], 2));
});

test('a run drops on any card one rank higher or on an empty column', () => {
  const g = empty(4);
  g.cols[0] = [card(5, 0)];
  g.cols[1] = [card(6, 1)];
  g.cols[2] = [card(7, 0)];
  assert.ok(E.canDrop(g, 0, 0, 1));
  assert.ok(!E.canDrop(g, 0, 0, 2));
  assert.ok(E.canDrop(g, 0, 0, 3));
  assert.ok(!E.canDrop(g, 0, 0, 0));
});

test('a move turns over the uncovered card and counts as one move', () => {
  const g = empty(1);
  g.cols[0] = [card(12, 0, false), card(5)];
  g.cols[1] = [card(6)];
  E.applyMove(g, 0, 1, 1);
  assert.deepEqual(g.cols[1].map(k => E.rankOf(k.id)), [6, 5]);
  assert.ok(g.cols[0][0].up);
  assert.equal(g.moves, 1);
  assert.equal(E.score(g), 499);
});

test('the stock will not deal over an empty column', () => {
  const g = E.newDeal(1, 5);
  assert.ok(E.canDeal(g));
  g.cols[3] = [];
  assert.ok(!E.canDeal(g));
  g.cols[3] = [card(1)];
  assert.equal(E.dealRow(g).length, 10);
  assert.equal(g.stock.length, 40);
  assert.ok(g.cols.every(c => c[c.length - 1].up));
});

test('a King-to-Ace run of one suit is collected and scores 100', () => {
  const g = empty(2);
  g.cols[4] = [card(3, 1, false), ...Array.from({ length: 13 }, (_, i) => card(13 - i, 0))];
  assert.equal(E.findComplete(g), 4);
  assert.equal(E.collect(g, 4).length, 13);
  assert.equal(g.found.length, 1);
  assert.ok(g.cols[4][0].up);
  assert.equal(E.score(g), 600);
  g.cols[5] = Array.from({ length: 13 }, (_, i) => card(13 - i, i % 2));   // alternating suits: not a run
  assert.equal(E.findComplete(g), -1);
});

test('hints prefer joining a suit and never suggest shuffling a whole column into a gap', () => {
  const g = empty(2);
  g.cols[0] = [card(5, 0)];
  g.cols[1] = [card(6, 0)];
  g.cols[2] = [card(6, 1)];
  const moves = E.legalMoves(g).filter(m => m.c === 0).sort((a, b) => b.s - a.s);
  assert.equal(moves[0].t, 1);
  assert.ok(moves.every(m => g.cols[m.t].length > 0));
});

test('snapshot and restore round-trip a game', () => {
  const g = E.newDeal(4, 9), before = E.snapshot(g);
  E.dealRow(g);
  E.restore(g, before);
  assert.deepEqual(E.snapshot(g), before);
});

test('a solver path replays to a win, so "solvable" deals really are', () => {
  let checked = 0;
  for (let seed = 1; seed <= 12 && checked < 3; seed++) {
    const deal = E.newDeal(1, seed), path = solve(deal, { playouts: 30, seed });
    if (!path) continue;
    const g = E.clone(deal);
    for (const step of path) {
      for (let c = E.findComplete(g); c >= 0; c = E.findComplete(g)) E.collect(g, c);
      if (step === 'deal') { assert.ok(E.canDeal(g)); E.dealRow(g); }
      else { assert.ok(E.isRun(g, g.cols[step[0]], step[1]) && E.canDrop(g, ...step)); E.applyMove(g, ...step); }
    }
    for (let c = E.findComplete(g); c >= 0; c = E.findComplete(g)) E.collect(g, c);
    assert.ok(E.isWon(g));
    checked++;
  }
  assert.equal(checked, 3);
});
