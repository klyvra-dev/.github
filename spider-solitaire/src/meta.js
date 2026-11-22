// Progression around the card game: experience and levels, the journey, daily goals, achievements and
// unlockable looks. Pure data and functions, no DOM, so it is covered by tests.
import { rng } from './engine.js';

export const XP = { run: 10, win: { 1: 60, 2: 120, 4: 250 }, daily: 80, goal: 50, star: 15 };

/** Level from total experience. Each level costs 50 more than the one before, starting at 150. */
export function levelOf(xp) {
  let level = 1, need = 150, into = xp;
  while (into >= need) { into -= need; level++; need = 150 + 50 * (level - 1); }
  return { level, into, need };
}

// The journey: an endless row of deals the solver has won. One suit to warm up, two suits after that.
export const journeySuits = n => (n <= 6 ? 1 : 2);
export const journeySeedBase = n => 700000 + n * 16;
/** One star for the win, a second for at most three hints, a third for no hints and at most ten undos. */
export const starsFor = ({ hints = 0, undos = 0 }) => 1 + (hints <= 3 ? 1 : 0) + (hints === 0 && undos <= 10 ? 1 : 0);

export const GOALS = [
  { id: 'runs', need: 4, text: 'Соберите 4 ряда' },
  { id: 'win', need: 1, text: 'Выиграйте партию' },
  { id: 'win2', need: 1, text: 'Выиграйте на двух мастях или сложнее' },
  { id: 'daily', need: 1, text: 'Соберите расклад дня' },
  { id: 'reveal', need: 30, text: 'Откройте 30 закрытых карт' },
  { id: 'nohint', need: 1, text: 'Победите без подсказок' },
  { id: 'journey', need: 1, text: 'Пройдите уровень пути' },
  { id: 'moves', need: 150, text: 'Сделайте 150 ходов' }
];
/** Three goals for a day, the same for everyone on that date. */
export function goalsFor(day) {
  const rand = rng(+day.replace(/-/g, '')), pool = GOALS.slice(), list = [];
  while (list.length < 3) list.push({ ...pool.splice(Math.floor(rand() * pool.length), 1)[0], got: 0 });
  return list;
}

export const BACKS = [
  { id: 'indigo', name: 'Индиго', level: 1, a: '#6673f2', b: '#3a3fb6' },
  { id: 'coral', name: 'Коралл', level: 2, a: '#f0705f', b: '#b93a4c' },
  { id: 'mint', name: 'Мята', level: 3, a: '#2fbf9b', b: '#12735f' },
  { id: 'sky', name: 'Небо', level: 4, a: '#4d8df0', b: '#2a4fb0' },
  { id: 'gold', name: 'Золото', level: 6, a: '#f2c14e', b: '#b97a1a' },
  { id: 'graphite', name: 'Графит', level: 8, a: '#565d78', b: '#1e2233' },
  { id: 'aurora', name: 'Сияние', level: 10, a: '#b06cf0', b: '#2fbf9b' }
];
export const TABLES = [
  { id: 'night', name: 'Полночь', level: 1, a: '#1c2140', b: '#4f5bd5' },
  { id: 'emerald', name: 'Изумруд', level: 2, a: '#12463a', b: '#1fa37c' },
  { id: 'bordeaux', name: 'Бордо', level: 3, a: '#4a1830', b: '#c2447a' },
  { id: 'ocean', name: 'Океан', level: 5, a: '#0f3552', b: '#2a9bd6' },
  { id: 'slate', name: 'Графит', level: 7, a: '#23262f', b: '#6b7280' },
  { id: 'sunset', name: 'Закат', level: 9, a: '#4a2418', b: '#f08a3c' }
];

const totalStars = p => Object.values(p.journey.stars).reduce((a, b) => a + b, 0);
export const ACHIEVEMENTS = [
  { id: 'first', name: 'Первая победа', text: 'Выиграйте любую партию', test: p => p.c.wins >= 1 },
  { id: 'two', name: 'Две масти', text: 'Выиграйте на двух мастях', test: p => p.c.w2 >= 1 },
  { id: 'four', name: 'Четыре масти', text: 'Выиграйте на четырёх мастях', test: p => p.c.w4 >= 1 },
  { id: 'clean', name: 'Чистая работа', text: 'Победите без единой отмены', test: p => p.c.noUndo >= 1 },
  { id: 'fast', name: 'Пять минут', text: 'Победите быстрее чем за 5 минут', test: p => p.c.fast >= 1 },
  { id: 'ten', name: 'Десятка', text: 'Одержите 10 побед', test: p => p.c.wins >= 10 },
  { id: 'fifty', name: 'Мастер паутины', text: 'Одержите 50 побед', test: p => p.c.wins >= 50 },
  { id: 'path10', name: 'В пути', text: 'Пройдите 10 уровней пути', test: p => p.journey.level > 10 },
  { id: 'path30', name: 'Дальняя дорога', text: 'Пройдите 30 уровней пути', test: p => p.journey.level > 30 },
  { id: 'stars30', name: 'Звездочёт', text: 'Соберите 30 звёзд в пути', test: p => totalStars(p) >= 30 },
  { id: 'week', name: 'Неделя подряд', text: 'Собирайте расклад дня 7 дней подряд', test: p => p.c.dailyBest >= 7 },
  { id: 'lvl5', name: 'Пятый уровень', text: 'Достигните 5 уровня', test: p => levelOf(p.xp).level >= 5 }
];

/** Fills in anything a saved profile lacks, so old saves keep working. */
export function normalize(saved) {
  const p = saved && typeof saved === 'object' ? saved : {};
  p.xp = p.xp | 0;
  p.journey = Object.assign({ level: 1, stars: {} }, p.journey);
  p.goals = p.goals && Array.isArray(p.goals.list) ? p.goals : { day: '', list: [] };
  p.ach = p.ach || {};
  p.c = Object.assign({ wins: 0, w1: 0, w2: 0, w4: 0, noUndo: 0, fast: 0, runs: 0, dailyBest: 0 }, p.c);
  p.back = p.back || 'indigo';
  p.table = p.table || 'night';
  return p;
}
export function ensureGoals(p, day) {
  if (p.goals.day !== day) p.goals = { day, list: goalsFor(day) };
  return p.goals.list;
}

/**
 * Feeds one game event into the profile and reports what it earned.
 * Events: { type: 'move' | 'reveal' | 'run' } and
 * { type: 'win', suits, time, hints, undos, daily, dailyStreak, journey }. Every event carries `day`.
 */
export function applyEvent(p, ev) {
  ensureGoals(p, ev.day);
  const before = levelOf(p.xp).level;
  const out = { xp: 0, goals: [], achievements: [], unlocked: [], levelUp: 0, stars: 0, newStars: 0 };
  const bump = (id, n = 1) => {
    for (const g of p.goals.list) {
      if (g.id !== id || g.got >= g.need) continue;
      g.got = Math.min(g.need, g.got + n);
      if (g.got === g.need) { out.goals.push(g.text); out.xp += XP.goal; }
    }
  };
  if (ev.type === 'move') bump('moves');
  else if (ev.type === 'reveal') bump('reveal', ev.n || 1);
  else if (ev.type === 'run') { p.c.runs++; out.xp += XP.run; bump('runs'); }
  else if (ev.type === 'win') {
    p.c.wins++; p.c['w' + ev.suits]++;
    out.xp += XP.win[ev.suits];
    if (!ev.undos) p.c.noUndo++;
    if (ev.time < 300) p.c.fast++;
    bump('win');
    if (ev.suits >= 2) bump('win2');
    if (!ev.hints) bump('nohint');
    if (ev.daily) { out.xp += XP.daily; bump('daily'); p.c.dailyBest = Math.max(p.c.dailyBest, ev.dailyStreak || 1); }
    if (ev.journey) {
      const s = starsFor(ev), prev = p.journey.stars[ev.journey] || 0;
      out.stars = s;
      if (s > prev) { out.newStars = s - prev; out.xp += out.newStars * XP.star; p.journey.stars[ev.journey] = s; }
      if (ev.journey === p.journey.level) p.journey.level++;
      bump('journey');
    }
  }
  p.xp += out.xp;
  const after = levelOf(p.xp).level;
  if (after > before) {
    out.levelUp = after;
    const fresh = u => u.level > before && u.level <= after;
    out.unlocked = [...BACKS.filter(fresh).map(u => `рубашка «${u.name}»`), ...TABLES.filter(fresh).map(u => `стол «${u.name}»`)];
  }
  for (const a of ACHIEVEMENTS) if (!p.ach[a.id] && a.test(p)) { p.ach[a.id] = true; out.achievements.push(a.name); }
  return out;
}
