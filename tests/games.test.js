import test from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, CARD_GAMES, cardsSectionOpen } from '../src/game/settings.js';

const OTHER = ['bingo', 'wordle', 'sudoku', 'pool'];

test('pure card games fold under Cards and the rest stay at the top level', () => {
  for (const key of Object.keys(GAMES)) assert.equal(CARD_GAMES.has(key), !OTHER.includes(key), key);
  for (const key of ['deal', 'poker', 'leastcount', 'callbridge', 'judgement', 'bluff', 'literature']) assert.equal(CARD_GAMES.has(key), true);
});

test('Cards starts open for a card game and shut otherwise, unless it was chosen', () => {
  assert.equal(cardsSectionOpen(null, 'bluff'), true);
  assert.equal(cardsSectionOpen(undefined, 'deal'), true);
  assert.equal(cardsSectionOpen(null, 'bingo'), false);
  assert.equal(cardsSectionOpen(null, 'pool'), false);
  assert.equal(cardsSectionOpen('0', 'literature'), false);
  assert.equal(cardsSectionOpen('1', 'wordle'), true);
});
