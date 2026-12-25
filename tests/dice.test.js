// Liar's dice: bids, counting, the bots' odds and whole games between bots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRaise, minQty, canRaise, countFace, parseMove, bidFaces, bidText, START_DICE } from '../src/dice/rules.js';
import { atLeast, decideMove } from '../src/dice/ai.js';
import { DiceGame } from '../src/dice/engine.js';
import { DiceAI } from '../src/dice/ai.js';

const opts = { wild: true, total: 15 };

test('a bid must top the last: more dice, or the same number of a higher face', () => {
  const prev = { qty: 4, face: 5 };
  assert.ok(isRaise({ qty: 4, face: 6 }, prev, opts));
  assert.ok(isRaise({ qty: 5, face: 2 }, prev, opts));
  assert.ok(!isRaise({ qty: 4, face: 5 }, prev, opts));
  assert.ok(!isRaise({ qty: 4, face: 3 }, prev, opts));
  assert.ok(!isRaise({ qty: 3, face: 6 }, prev, opts));
  assert.ok(!isRaise({ qty: 16, face: 6 }, prev, opts), 'no more dice than there are');
  assert.equal(minQty(6, prev), 4);
  assert.equal(minQty(2, prev), 5);
  assert.equal(minQty(3, null), 1);
});

test('ones: wild ones count for every face and are not bid on; plain ones are', () => {
  assert.deepEqual(bidFaces(true), [2, 3, 4, 5, 6]);
  assert.deepEqual(bidFaces(false), [1, 2, 3, 4, 5, 6]);
  assert.ok(!isRaise({ qty: 2, face: 1 }, null, { wild: true, total: 10 }));
  assert.ok(isRaise({ qty: 2, face: 1 }, null, { wild: false, total: 10 }));
  assert.equal(countFace([1, 1, 5, 5, 3], 5, true), 4);
  assert.equal(countFace([1, 1, 5, 5, 3], 5, false), 2);
  assert.equal(countFace([1, 1, 5, 5, 3], 1, false), 2);
});

test('a call needs a bid to call, and a bid at every die of the top face ends the raising', () => {
  assert.equal(parseMove({ liar: true }, null, opts), null);
  assert.deepEqual(parseMove({ liar: true }, { qty: 2, face: 3 }, opts), { liar: true });
  assert.equal(parseMove({ bid: { qty: 1, face: 9 } }, null, opts), null);
  assert.ok(canRaise({ qty: 15, face: 5 }, opts));
  assert.ok(!canRaise({ qty: 15, face: 6 }, opts));
  assert.equal(bidText({ qty: 1, face: 6 }), '1 six');
  assert.equal(bidText({ qty: 4, face: 6 }), '4 sixes');
});

test('the odds: at least k of n', () => {
  assert.equal(atLeast(0, 5, 0.5), 1);
  assert.equal(atLeast(6, 5, 0.5), 0);
  assert.ok(Math.abs(atLeast(1, 2, 0.5) - 0.75) < 1e-9);
  assert.ok(Math.abs(atLeast(2, 3, 1 / 6) - (3 * (1 / 36) * (5 / 6) + 1 / 216)) < 1e-9);
});

test('bots call what cannot be true and never call what must be', () => {
  // 10 dice: ours 5 fives; the bid "6 fives" is already true with one more five or one anywhere.
  const sure = decideMove({ mine: [5, 5, 5, 5, 5], total: 10, prev: { qty: 5, face: 5, by: 1 }, wild: true });
  assert.ok(sure.bid, 'five fives in hand: 5 fives is certain');
  const impossible = decideMove({ mine: [2, 3, 4, 6, 6], total: 6, prev: { qty: 3, face: 5, by: 1 }, wild: true });
  assert.ok(impossible.liar, 'one hidden die cannot make 3 fives');
  const open = decideMove({ mine: [2, 2, 4, 6, 6], total: 15, prev: null, wild: true });
  assert.ok(open.bid && isRaise(open.bid, null, { wild: true, total: 15 }));
});

test('whole games between bots: a die lost each round, one player left', async () => {
  for (let g = 0; g < 60; g++) {
    const n = 2 + (g % 5);
    const players = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, controller: new DiceAI() }));
    const game = new DiceGame({ players, ones: g % 2 ? 'wild' : 'plain' });
    const winner = await game.run();
    const { state } = game;
    const left = state.players.reduce((s, p) => s + p.count, 0);
    assert.equal(n * START_DICE - left, state.round);
    assert.equal(state.players.filter((p) => p.count > 0).length, 1);
    assert.equal(winner.count > 0, true);
    assert.equal(state.wild, g % 2 === 1);
  }
});

test('an answer that will not do is played by the bot instead', async () => {
  const silly = { chooseDiceBid: async () => ({ bid: { qty: -3, face: 1 } }) };
  const players = [{ name: 'You', isHuman: true, controller: silly }, { name: 'Bot', controller: new DiceAI() }];
  const game = new DiceGame({ players });
  const winner = await game.run();
  assert.ok(winner);
});
