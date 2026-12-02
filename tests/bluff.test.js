import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEQUENCE, nextRank, isTruthful, takePlay, pileTaker, dealAll, buildDeck, leader, rankPlural } from '../src/bluff/rules.js';
import { decideLay, decideCall } from '../src/bluff/ai.js';
import { BluffGame } from '../src/bluff/engine.js';
import { BluffAI } from '../src/bluff/ai.js';

test('the call runs ace, two, through king, and back to ace', () => {
  assert.deepEqual(SEQUENCE.slice(0, 3), [14, 2, 3]);
  assert.equal(nextRank(14), 2);
  assert.equal(nextRank(13), 14);
  assert.equal(nextRank(10), 11);
  assert.equal(rankPlural(14), 'Aces');
  assert.equal(rankPlural(12), 'Queens');
  assert.equal(rankPlural(6), 'Sixes');
});

test('a truthful play is one to four cards of the called rank', () => {
  const deck = buildDeck();
  const aces = deck.filter((c) => c.rank === 14);
  assert.equal(isTruthful(aces, 14), true);
  assert.equal(isTruthful(aces.slice(0, 1), 14), true);
  assert.equal(isTruthful([], 14), false);
  assert.equal(isTruthful([...aces, deck.find((c) => c.rank === 2)], 14), false);
  assert.equal(isTruthful([deck.find((c) => c.rank === 2)], 14), false);
  assert.equal(pileTaker(true), 'caller');
  assert.equal(pileTaker(false), 'player');
});

test('only cards you hold can be laid, and at most four', () => {
  const hand = buildDeck().slice(0, 6);
  assert.equal(takePlay(hand, [hand[0].id, hand[1].id]).length, 2);
  assert.equal(takePlay(hand, [hand[0].id, hand[0].id]).length, 1);
  assert.equal(takePlay(hand, []), null);
  assert.equal(takePlay(hand, [999]), null);
  assert.equal(takePlay(hand, hand.map((c) => c.id).concat([hand[0].id])), null);
});

test('the whole deck is dealt and the ace of spades leads', () => {
  const deck = buildDeck();
  for (const n of [2, 3, 5, 8]) {
    const hands = dealAll(deck, n);
    assert.equal(hands.reduce((s, h) => s + h.length, 0), 52);
    const sizes = hands.map((h) => h.length).sort((a, b) => a - b);
    assert.ok(sizes.at(-1) - sizes[0] <= 1);
  }
  const hands = dealAll(deck, 4);
  assert.equal(leader(hands), hands.findIndex((h) => h.some((c) => c.key === 'spades-14')));
});

test('a bot lays real cards of the rank, and calls when the play is impossible', () => {
  const deck = buildDeck();
  const hand = deck.filter((c) => c.rank === 7 || c.rank === 9).slice(0, 5);
  const sevens = hand.filter((c) => c.rank === 7);
  assert.deepEqual(decideLay(hand, 7).sort(), sevens.map((c) => c.id).sort());
  assert.equal(decideLay(hand, 2).length, 1);
  assert.equal(decideCall(hand, 3, 7, () => 0), true);
  assert.equal(decideCall([], 1, 4, () => 0.5), false);
});

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('bots play a hand out and the winner has no cards', async () => {
  const rng = mulberry32(3);
  const players = ['Ada', 'Bo', 'Cy', 'Di'].map((name) => ({ name, controller: new BluffAI({ delay: 0, rng }) }));
  const game = new BluffGame({ players, rng });
  const winner = await game.run();
  assert.equal(game.state.phase, 'over');
  assert.equal(winner.hand.length, 0);
  const left = game.state.players.reduce((s, p) => s + p.hand.length, 0) + game.state.pile.length;
  assert.equal(left, 52);
  assert.ok(game.state.lays < 800);
});
