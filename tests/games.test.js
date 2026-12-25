import test from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, CARD_GAMES, pickerLevels } from '../src/game/settings.js';

test('Monopoly Deal stays on the top list and the other card games open under Cards', () => {
  const { top, cards } = pickerLevels();
  assert.deepEqual(top, ['deal', 'cards', 'liarsdice', 'bingo', 'wordle', 'doodle', 'sudoku', 'pool']);
  assert.deepEqual(cards, ['callbridge', 'judgement', 'leastcount', 'poker', 'bluff', 'literature']);
  assert.equal(CARD_GAMES.has('deal'), false);
  for (const key of cards) assert.equal(CARD_GAMES.has(key), true);
  for (const key of Object.keys(GAMES)) assert.equal(top.includes(key) || cards.includes(key), true, key);
});
