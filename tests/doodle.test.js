import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/doodle/rules.js';
import { WORDS } from '../src/doodle/words.js';
import { DoodleGame } from '../src/doodle/engine.js';
import { DoodleAI } from '../src/doodle/ai.js';

test('guesses are compared without case or extra spaces, and one letter off is close', () => {
  assert.equal(R.normalize('  Ice   CREAM! '), 'ice cream');
  assert.equal(R.isClose('hous', 'house'), true);
  assert.equal(R.isClose('houze', 'house'), true);
  assert.equal(R.isClose('mouse', 'house'), true);
  assert.equal(R.isClose('horse', 'house'), true);
  assert.equal(R.isClose('hose', 'house'), true);
  assert.equal(R.isClose('house', 'house'), false);
  assert.equal(R.isClose('cat', 'car'), false); // too short to hint
  assert.equal(R.isClose('hoses', 'house'), false);
});

test('the word shows as blanks, with spaces and given-away letters', () => {
  assert.equal(R.maskWord('ice cream', []), '___ _____');
  assert.equal(R.maskWord('ice cream', [0, 5]), 'i__ _r___');
  assert.equal(R.hintCount('cat'), 1);
  assert.equal(R.hintCount('at'), 0);
  assert.equal(R.hintCount('ice cream'), 2);
});

test('every word is lower-case letters, listed once, and every doodle fits the canvas', () => {
  const seen = new Set();
  for (const { word, doodle } of WORDS) {
    assert.match(word, /^[a-z]+( [a-z]+)*$/, word);
    assert.equal(seen.has(word), false, word);
    seen.add(word);
    for (const s of doodle ?? []) {
      assert.equal(s.p.length % 2, 0, word);
      assert.ok(s.c >= 0 && s.c < R.COLORS.length && s.w >= 0 && s.w < R.SIZES.length, word);
      for (let i = 0; i < s.p.length; i += 2) {
        assert.ok(s.p[i] >= 0 && s.p[i] <= R.WIDTH && s.p[i + 1] >= 0 && s.p[i + 1] <= R.HEIGHT, `${word} ${s.p[i]},${s.p[i + 1]}`);
      }
    }
  }
  assert.ok(WORDS.filter((w) => w.doodle).length >= 40);
  assert.ok(WORDS.length >= 1000);
});

test('ops from a browser are cleaned, and strokes grow, undo and clear', () => {
  const ink = R.emptyInk();
  const ops = R.cleanOps([{ t: 's', k: 7, c: 0, w: 1, p: [10.4, 20, -5, 9000, 'x', 3] }, { t: 'boom' }, null, { t: 's', k: 7, c: 99, w: 1, p: [1, 1] }]);
  assert.deepEqual(ops, [{ t: 's', k: 7, c: 0, w: 1, p: [10, 20, 0, 750] }]);
  R.applyOps(ink, ops);
  R.applyOps(ink, [{ t: 's', k: 7, c: 0, w: 1, p: [30, 30] }]);
  assert.equal(ink.strokes.length, 1);
  assert.deepEqual(ink.strokes[0].p, [10, 20, 0, 750, 30, 30]);
  R.applyOps(ink, [{ t: 's', k: 8, c: 3, w: 2, p: [1, 2] }]);
  assert.equal(ink.strokes.length, 2);
  assert.equal(ink.points, 4);
  R.applyOps(ink, [{ t: 'u' }]);
  assert.equal(ink.strokes.length, 1);
  assert.equal(ink.points, 3);
  assert.deepEqual(R.applyOps(ink, [{ t: 'x' }, { t: 'x' }]), [{ t: 'x' }]);
  assert.equal(ink.points, 0);
});

test('only the drawer can draw, and only while drawing', async () => {
  const quiet = { chooseWord: async () => 0, chooseAnswer: () => new Promise(() => {}) };
  const game = new DoodleGame({ players: [{ name: 'A', controller: quiet }, { name: 'B', controller: quiet }], drawMs: 60, pickMs: 20, laps: 1 });
  const run = game.run();
  await new Promise((r) => setTimeout(r, 400));
  // Turn 1 is A's; the drawing has ended by now, or is under way.
  assert.equal(game.draw(1, [{ t: 's', k: 1, c: 0, w: 0, p: [1, 1] }]).length, 0);
  game.abort();
  await run.catch(() => {});
});

test('bots play whole games: everyone draws, scores add up and someone wins', async () => {
  for (const n of [2, 3, 5]) {
    const players = Array.from({ length: n }, (_, i) => ({ name: `Bot ${i}`, controller: new DoodleAI({ delay: 0 }) }));
    const game = new DoodleGame({ players, drawMs: 400, pickMs: 50 });
    const strokes = [];
    game.on((type, data) => type === 'strokes' && strokes.push(data));
    const winner = await game.run();
    const { state } = game;
    assert.equal(state.phase, 'over');
    assert.equal(state.history.length, state.turns);
    assert.equal(state.turns, n * R.lapsFor(n));
    // Each player drew their share of the turns, a different word each time.
    for (let i = 0; i < n; i++) assert.equal(state.history.filter((h) => h.drawer === i).length, R.lapsFor(n));
    assert.equal(new Set(state.history.map((h) => h.word)).size, state.turns);
    for (const h of state.history) assert.ok(R.doodleOf(h.word), `bots draw words they know: ${h.word}`);
    assert.ok(strokes.length > 0);
    assert.ok(winner && state.winners.includes(winner));
    assert.equal(winner.score, Math.max(...state.players.map((p) => p.score)));
  }
});

test('Doodle rounds: 1 to 5 times round the table, 2 by default', async () => {
  const { lapCount, LAP_COUNTS, DEFAULT_LAPS } = await import('../src/doodle/rules.js');
  assert.deepEqual(LAP_COUNTS, [1, 2, 3, 4, 5]);
  assert.equal(lapCount(4), 4);
  assert.equal(lapCount(0), DEFAULT_LAPS);
  assert.equal(lapCount(9), DEFAULT_LAPS);
  const { DoodleGame } = await import('../src/doodle/engine.js');
  const players = Array.from({ length: 3 }, (_, i) => ({ name: `P${i}`, isHuman: false, controller: {} }));
  assert.equal(new DoodleGame({ players, laps: 4 }).state.turns, 12);
  assert.equal(new DoodleGame({ players }).state.turns, 9);
});
