import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/meta.js';

const day = '2026-11-22';
const fresh = () => M.normalize(null);

test('levels cost 150, 200, 250… experience', () => {
  assert.deepEqual(M.levelOf(0), { level: 1, into: 0, need: 150 });
  assert.deepEqual(M.levelOf(149), { level: 1, into: 149, need: 150 });
  assert.deepEqual(M.levelOf(150), { level: 2, into: 0, need: 200 });
  assert.deepEqual(M.levelOf(350), { level: 3, into: 0, need: 250 });
});

test('a day has three different goals, the same for everyone', () => {
  const a = M.goalsFor(day), b = M.goalsFor(day);
  assert.deepEqual(a, b);
  assert.equal(new Set(a.map(g => g.id)).size, 3);
  assert.ok(a.every(g => g.got === 0));
  assert.notDeepEqual(M.goalsFor('2026-11-23').map(g => g.id), a.map(g => g.id));
});

test('stars: win, few hints, clean game', () => {
  assert.equal(M.starsFor({ hints: 9, undos: 0 }), 1);
  assert.equal(M.starsFor({ hints: 2, undos: 0 }), 2);
  assert.equal(M.starsFor({ hints: 0, undos: 30 }), 2);
  assert.equal(M.starsFor({ hints: 0, undos: 10 }), 3);
});

test('a finished goal pays experience once', () => {
  const p = fresh();
  p.goals = { day, list: [{ id: 'runs', need: 2, text: 'x', got: 0 }] };
  assert.equal(M.applyEvent(p, { type: 'run', day }).xp, M.XP.run);
  const r = M.applyEvent(p, { type: 'run', day });
  assert.deepEqual(r.goals, ['x']);
  assert.equal(r.xp, M.XP.run + M.XP.goal);
  assert.equal(M.applyEvent(p, { type: 'run', day }).xp, M.XP.run);
});

test('winning a journey level records stars and opens the next one', () => {
  const p = fresh();
  p.goals = { day, list: [] };
  const r = M.applyEvent(p, { type: 'win', suits: 1, time: 400, hints: 0, undos: 2, journey: 1, day });
  assert.equal(r.stars, 3);
  assert.equal(p.journey.level, 2);
  assert.equal(r.xp, M.XP.win[1] + 3 * M.XP.star);
  assert.deepEqual(r.achievements, ['Первая победа']);
  // replaying it with a worse result changes nothing
  const again = M.applyEvent(p, { type: 'win', suits: 1, time: 400, hints: 9, undos: 2, journey: 1, day });
  assert.equal(again.newStars, 0);
  assert.equal(p.journey.stars[1], 3);
  assert.equal(p.journey.level, 2);
  assert.deepEqual(again.achievements, []);
});

test('levelling up reports the looks it unlocks', () => {
  const p = fresh();
  p.goals = { day, list: [] };
  p.xp = 140;
  const r = M.applyEvent(p, { type: 'win', suits: 1, time: 999, hints: 5, undos: 5, day });
  assert.equal(r.levelUp, 2);
  assert.deepEqual(r.unlocked, ['рубашка «Коралл»', 'стол «Изумруд»']);
});

test('old saves are filled in', () => {
  const p = M.normalize({ xp: 20, c: { wins: 3 } });
  assert.equal(p.c.wins, 3);
  assert.equal(p.c.w4, 0);
  assert.equal(p.journey.level, 1);
  assert.equal(p.back, 'indigo');
});
