// Computer players for Doodle. A bot draws only the words it has a doodle for, a
// stroke at a time at a person's pace, with a slightly shaky hand. As a guesser it
// can't see the picture, so it plays the part: it guesses words that fit the blanks
// now and then, and gets the right one more often the more has been drawn and the
// longer the turn has gone on. Some turns it never gets it.
import { WORDS } from './words.js';
import { doodleOf, maskWord } from './rules.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Points sent at a time while a bot draws a stroke.
const CHUNK = 6;

export class DoodleAI {
  // delay: one unit of a bot's time (ms); a guess takes several of those.
  constructor({ delay = 0, rng = Math.random } = {}) {
    this.delay = delay;
    this.rng = rng;
    this.turn = 0;
    this.tries = 0;
    this.tried = new Set();
  }

  // Bots can only draw words with a doodle.
  get needsDoodle() {
    return true;
  }

  async chooseWord(game, me, choices) {
    if (this.delay) await sleep(this.delay * (2 + this.rng() * 3));
    const known = choices.map((w, i) => (doodleOf(w) ? i : -1)).filter((i) => i >= 0);
    const from = known.length ? known : choices.map((_, i) => i);
    return from[Math.floor(this.rng() * from.length)];
  }

  // Draws the word's doodle stroke by stroke until it's done or the turn is over.
  async drawWord(game, me, { word, isOver }) {
    const doodle = doodleOf(word);
    if (!doodle) return;
    const total = doodle.reduce((n, s) => n + s.p.length / 2, 0);
    // About half the turn at the bots' pace (30 s of an 80 s turn).
    const budget = this.delay * 30;
    const chunks = doodle.reduce((n, s) => n + Math.ceil(s.p.length / 2 / CHUNK), 0);
    const step = budget / Math.max(1, chunks);
    const shake = () => Math.round((this.rng() - 0.5) * 10);
    let key = Math.floor(this.rng() * 1e6);
    if (this.delay) await sleep(this.delay * 2);
    for (const stroke of doodle) {
      if (isOver()) return;
      key++;
      const pts = [];
      for (let i = 0; i < stroke.p.length; i += 2) pts.push(stroke.p[i] + shake(), stroke.p[i + 1] + shake());
      for (let i = 0; i < pts.length; i += CHUNK * 2) {
        if (isOver()) return;
        // Each chunk starts where the last ended, so the line has no gaps.
        const from = Math.max(0, i - 2);
        game.draw(me.id, [{ t: 's', k: key, c: stroke.c, w: stroke.w, p: pts.slice(from, i + CHUNK * 2) }]);
        await sleep(step);
      }
      // A breath between strokes.
      if (this.delay) await sleep(this.delay * (0.3 + this.rng() * 0.5));
    }
    return total;
  }

  async chooseAnswer(game, me) {
    const { state } = game;
    if (state.turn !== this.turn) {
      this.turn = state.turn;
      this.tries = 0;
      this.tried = new Set();
    }
    const turn = state.turn;
    // Think, and wait for something to be drawn first.
    do {
      await sleep(this.delay ? this.delay * (6 + this.rng() * 8) : 0);
      if (state.turn !== turn || state.phase !== 'draw' || me.guessed) return null;
    } while (!state.ink.points && this.delay);
    this.tries++;
    const word = state.word;
    if (!word) return null;
    // How much of the picture there is, and how far the turn has gone.
    const doodle = doodleOf(word);
    const drawn = Math.min(1, state.ink.points / (doodle ? doodle.reduce((n, s) => n + s.p.length / 2, 0) : 150));
    const gone = state.endsAt && state.startedAt ? Math.min(1, (Date.now() - state.startedAt) / (state.endsAt - state.startedAt)) : 0;
    const chance = Math.min(0.85, 0.05 + 0.5 * drawn * Math.sqrt(gone) + 0.08 * this.tries + 0.15 * (state.revealed.length / Math.max(1, word.length)));
    if (this.rng() < chance) return word;
    return this.wrongGuess(word, state.revealed);
  }

  // A word that fits the blanks shown so far, not tried yet this turn.
  wrongGuess(word, revealed) {
    const mask = maskWord(word, revealed);
    const fits = (w) => w.length === word.length && [...mask].every((c, i) => c === '_' || c === w[i]);
    const pool = WORDS.map((w) => w.word).filter((w) => w !== word && !this.tried.has(w));
    const near = pool.filter(fits);
    const from = near.length ? near : pool;
    const guess = from[Math.floor(this.rng() * from.length)] ?? 'hmm';
    this.tried.add(guess);
    return guess;
  }
}
