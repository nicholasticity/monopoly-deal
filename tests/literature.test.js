import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeck, HALVES, validAsk, judgeClaim, halfOf, teamOf, legalAsks, tableSize } from '../src/literature/rules.js';
import { LiteratureGame } from '../src/literature/engine.js';
import { LiteratureAI, locate } from '../src/literature/ai.js';

test('the deck is 48 cards in eight half-suits, with the eights removed', () => {
  const deck = buildDeck();
  assert.equal(deck.length, 48);
  assert.equal(deck.some((c) => c.rank === 8), false);
  assert.equal(HALVES.length, 8);
  for (const half of HALVES) {
    assert.equal(half.cards.length, 6);
    assert.ok(half.cards.every((key) => deck.some((c) => c.key === key)));
    assert.ok(half.cards.every((key) => halfOf(deck.find((c) => c.key === key)) === half.key));
  }
  assert.equal(tableSize(6), 6);
  assert.equal(tableSize(8), 8);
  assert.equal(tableSize(4), null);
  assert.equal(teamOf(0), 0);
  assert.equal(teamOf(1), 1);
  assert.equal(teamOf(5), 1);
});

function hand(keys) {
  return keys.map((key) => {
    const [suit, rank] = key.split('-');
    return { key, suit, rank: Number(rank) };
  });
}

function players(hands) {
  return hands.map((keys, id) => ({ id, team: id % 2, hand: hand(keys) }));
}

test('a question needs a card of that half-suit, and it cannot be a card you hold', () => {
  const mine = hand(['hearts-12']);
  const them = hand(['hearts-14', 'clubs-2']);
  assert.equal(validAsk(mine, them, hand(['hearts-14'])[0], false), true);
  assert.equal(validAsk(mine, them, hand(['hearts-12'])[0], false), false);
  assert.equal(validAsk(mine, them, hand(['hearts-2'])[0], false), false);
  assert.equal(validAsk(mine, them, hand(['hearts-9'])[0], true), false);
  assert.equal(validAsk(mine, hand([]), hand(['hearts-9'])[0], false), false);
  const asks = legalAsks({ id: 0, team: 0, hand: mine }, [
    { id: 0, team: 0, hand: mine },
    { id: 1, team: 1, hand: them },
    { id: 2, team: 0, hand: hand(['spades-2']) },
  ]);
  assert.ok(asks.every((a) => a.target === 1));
  assert.ok(asks.some((a) => a.key === 'hearts-14'));
  assert.equal(asks.some((a) => a.key === 'hearts-2'), false);
});

test('a claim scores for the right seats, is set aside for the wrong seats, and is lost when the other team holds one', () => {
  const lowHearts = ['hearts-2', 'hearts-3', 'hearts-4', 'hearts-5', 'hearts-6', 'hearts-7'];
  const seats = { 'hearts-2': 0, 'hearts-3': 0, 'hearts-4': 2, 'hearts-5': 2, 'hearts-6': 4, 'hearts-7': 4 };
  const owned = players([
    ['hearts-2', 'hearts-3'],
    [],
    ['hearts-4', 'hearts-5'],
    [],
    ['hearts-6', 'hearts-7'],
    [],
  ]);
  assert.equal(judgeClaim('hearts-low', seats, owned, 0).result, 'team');
  const wrong = { ...seats, 'hearts-4': 0, 'hearts-2': 2 };
  assert.equal(judgeClaim('hearts-low', wrong, owned, 0).result, 'cancelled');
  const stolen = players([
    ['hearts-2', 'hearts-3', 'hearts-4', 'hearts-6', 'hearts-7'],
    ['hearts-5'],
    [],
    [],
    [],
    [],
  ]);
  assert.equal(judgeClaim('hearts-low', Object.fromEntries(lowHearts.map((k) => [k, 0])), stolen, 0).result, 'opponents');
});

test('misses and hits narrow where a card can sit', () => {
  const deck = buildDeck();
  const me = { id: 0, team: 0, hand: deck.filter((c) => c.suit === 'clubs' && c.rank <= 7) };
  const state = {
    players: [0, 1, 2, 3, 4, 5].map((id) => ({ id, team: id % 2, hand: id === 0 ? me.hand : [{ key: `x-${id}` }] })),
    books: [],
    questions: [
      { asker: 0, target: 1, key: 'hearts-9', hit: false },
      { asker: 2, target: 1, key: 'hearts-10', hit: true },
    ],
  };
  const loc = locate(state, me);
  assert.equal(loc.get('clubs-2').has(0), true);
  assert.equal(loc.get('clubs-2').size, 1);
  assert.equal(loc.get('hearts-9').has(1), false);
  assert.equal(loc.get('hearts-9').has(0), false);
  assert.deepEqual([...loc.get('hearts-10')], [2]);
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

test('six bots claim every half-suit and the scores add up', async () => {
  const rng = mulberry32(9);
  const players = ['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Fay'].map((name) => ({ name, controller: new LiteratureAI({ delay: 0, rng }) }));
  const game = new LiteratureGame({ players, rng });
  await game.run();
  const { state } = game;
  assert.equal(state.phase, 'over');
  assert.equal(state.books.length, 8);
  const scored = state.books.filter((b) => b.result !== 'cancelled').length;
  assert.equal(state.scores[0] + state.scores[1], scored);
  assert.equal(state.players.every((p) => p.hand.length === 0), true);
  assert.ok(state.winners.length >= 3);
});
