// Settings shared by the browser and the multiplayer server.

// The games on offer. Each seats two to five players against the computer, and up to
// eight in an online room.
export const GAMES = {
  deal: { name: 'Monopoly Deal', tagline: 'Collect three full property sets of different colours to win.' },
  callbridge: { name: 'Call Bridge', tagline: 'Bid the tricks you’ll take, then take at least that many — but not twice as many.' },
  judgement: { name: 'Judgement', tagline: 'Bid exactly the tricks you’ll take. Hands go from 7 cards down to 1 and back up.' },
  leastcount: { name: 'Least Count', tagline: 'Throw your high cards, keep the low ones, and call Show when your hand is the smallest.' },
  poker: { name: 'Poker', tagline: 'No-limit Texas Hold’em. Bet, raise or fold through the community cards; the last stack wins.' },
  bluff: { name: 'Bluff', tagline: 'Lay cards face down and call the next rank. Call bluff, or be the first to run out of cards.' },
  literature: { name: 'Literature', tagline: 'Two teams ask for cards and claim half-suits. Remember every question.' },
  liarsdice: { name: 'Liar’s Dice', tagline: 'Roll under your cup and bid on the whole table’s dice. Call a liar, or lose a die.' },
  bingo: { name: 'Bingo', tagline: 'Arrange 1–25 on your grid, take turns calling numbers, and be the first to cross off five lines.' },
  wordle: { name: 'Wordle', tagline: 'Everyone races to guess the same five-letter word. The first to get it scores a point.' },
  doodle: { name: 'Doodle', tagline: 'One player draws a secret word and everyone else races to guess it. Then the pen moves on.' },
  sudoku: { name: 'Sudoku', tagline: 'Fill the grid so every row, column and box has 1 to 9. Race the others on the same puzzle.' },
  // 8-ball: two players, or four as two teams.
  pool: { name: 'Pool', tagline: 'Eight-ball: pot all your solids or stripes, then sink the 8. One on one, teams of any size, or three to five with a set each.' },
};
export const DEFAULT_GAME = 'deal';

// The trick-taking games: Call Bridge and Judgement share a table, prompts and deck.
export const TRICK_GAMES = new Set(['callbridge', 'judgement']);
// The games played with the 52-card deck, in the deck style picked (classic, fantasy or colours).
export const PLAYING_CARD_GAMES = new Set([...TRICK_GAMES, 'leastcount', 'poker', 'bluff', 'literature']);
// Games on the Cards screen. Monopoly Deal is a card game too, and stays on the top-level list.
export const CARD_GAMES = PLAYING_CARD_GAMES;

// Top-level picker order, with a 'cards' entry where that screen opens, and the
// games listed on the Cards screen. Anything new in GAMES lands in one of the two.
export function pickerLevels() {
  const top = ['deal', 'cards'];
  const cards = [];
  for (const key of Object.keys(GAMES)) {
    if (key === 'deal') continue;
    (CARD_GAMES.has(key) ? cards : top).push(key);
  }
  return { top, cards };
}

// Enough for a full online room (seven besides the host); solo play has up to four.
export const BOT_NAMES = ['Rich Uncle Pennybags', 'Lady Luck', 'The Baron', 'Madame Mortgage', 'Monty Mogul', 'Penny Profit', 'Captain Cash', 'Duke of Deeds'];

// How fast every game goes. delay: AI thinking time per decision (ms); pace: multiplier
// on animation pauses (1 is the pauses as written in the engines). Wordle bots think
// slower (wordleDelay), at about a person's pace: some 50 s a word, so you can race them.
// Sudoku bots too (sudokuDelay, a unit of their time per cell, src/sudoku/ai.js).
export const SPEED = { delay: 380, pace: 0.6, wordleDelay: 850, sudokuDelay: 1000, doodleDelay: 1000 };

// A bot's thinking time per decision in this game (ms).
export const botDelay = (kind) => ({ wordle: SPEED.wordleDelay, sudoku: SPEED.sudokuDelay, doodle: SPEED.doodleDelay })[kind] ?? SPEED.delay;

// Pool's shots play out in real time, and Wordle's and Sudoku's pauses stay put: the
// speed's pace (shorter pauses) is for the other games.
// Liar's dice paces itself: the dice show for as long as it takes to count them.
export const paceFor = (kind) => (kind === 'wordle' || kind === 'pool' || kind === 'sudoku' || kind === 'doodle' || kind === 'liarsdice' ? 1 : SPEED.pace);

// Most seats a game has in an online room: pool's 8-ball seats everyone as two teams
// (one a player bigger when the number is odd); own sets (poolRules 'sets') up to five.
// Liar's dice seats up to six (thirty dice).
export const maxFor = (kind, poolRules = '8ball') => (kind === 'pool' && poolRules === 'sets' ? 5 : kind === 'liarsdice' ? 6 : MAX_PLAYERS);
// Pool's two games: 8-ball, and own sets (three to five players, a set each).
export const POOL_RULES = { '8ball': { name: '8-Ball' }, sets: { name: 'Own sets' } };

// Most players an online room seats (solo play has up to four bots, src/ui/hud.js).
export const MAX_PLAYERS = 8;

// Seconds an online player gets for each decision before a bot decides for them.
// Then Call Bridge's and Judgement's (calling trumps and bidding: 2 minutes; playing a
// card: 90 s), Bingo's
// (arranging your grid and calling a number). A Wordle guess has as long as the word
// stays open (ROUND_SECONDS in wordle/rules.js); the word closes first. A Sudoku player
// has five minutes for each number they put in (cell) before a bot fills in for them, and
// a Least Count player 45 s to throw (or call Show), and a Poker player 45 s to act.
// Doodle: 20 s for the drawer to pick a word (the turn itself is 80 s); a guess can
// take as long as the turn lasts. Liar's dice: 45 s to bid or call.
export const TIMEOUTS = { turn: 90, payment: 45, justsayno: 30, discard: 45, trump: 120, bid: 120, play: 90, arrange: 60, call: 30, guess: 180, shot: 60, cell: 300, throw: 45, act: 45, lay: 45, doubt: 20, lit: 60, seat: 30, word: 20, answer: 120, dicebid: 45 };
