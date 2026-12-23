// Doodle engine: owns the state and runs the game. Same interface as the other
// engines (events, sync, ask, abort), so the view, server and HUD can drive it.
//
// Each turn one player draws and everyone else guesses at once:
//   chooseWord(game, me, choices)  the drawer picks one of a few words (an index)
//   drawWord(game, me, ctx)        the drawer draws (bots only; people draw through
//                                  game.draw from the table, or online from the server)
//   chooseAnswer(game, me)         a guesser's next guess (asked again after each)
//   stopAnswer(game, me)           the turn is over: drop the guess being made
// The drawing itself goes into the state as it's made (game.draw), and each batch is
// also emitted as a 'strokes' event, so online rooms can pass it on piece by piece.
import { GameAborted } from '../game/engine.js';
import * as R from './rules.js';

const you = (p) => p.name === 'You';
const verb = (p, third, base) => (you(p) ? base : third);
const listNames = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
// Lines in the guess list; older ones drop off.
const FEED_KEEP = 40;
// A guess that won't do (empty, or online, anything at all) counts as a miss; this
// many in a row and that player sits the turn out.
const MAX_MISSES = 5;

export class DoodleGame {
  // drawMs / pickMs: how long a turn's drawing and the word pick last (tests shorten them).
  // laps: how many times everyone draws (by default, fewer the more players).
  constructor({ players, view = null, rng = Math.random, drawMs = R.DRAW_SECONDS * 1000, pickMs = R.PICK_SECONDS * 1000, laps = null }) {
    this.kind = 'doodle';
    this.view = view;
    this.rng = rng;
    this.drawMs = drawMs;
    this.pickMs = pickMs;
    this.aborted = false;
    this.listeners = new Set();
    this.endTurn = null;
    this.used = new Set();
    this.feedNo = 0;
    const n = players.length;
    this.state = {
      players: players.map((p, i) => ({
        id: i, name: p.name, isHuman: !!p.isHuman, controller: p.controller,
        score: 0, gained: 0, guessed: false,
      })),
      // Turn number (1-based) and how many turns in all.
      turn: 0,
      turns: n * (laps ?? R.lapsFor(n)),
      drawer: null,
      phase: 'setup',
      // The drawer's choices while picking, and the word once picked; the server only
      // sends the word to the drawer and to whoever has guessed it, until the turn's over.
      choices: [],
      word: null,
      // Which letters have been given away (indexes into the word).
      revealed: [],
      // The drawing: { strokes, open, points }, and the drawer's last batch number.
      ink: R.emptyInk(),
      inkSeq: 0,
      // Guesses and news, newest last: { no, by, text, kind: 'miss' | 'close' | 'got' | 'drawing' | 'info', to, points }.
      // A 'close' line is only for its guesser (`to`).
      feed: [],
      // Who got it this turn, in order.
      got: [],
      // When the drawing (or the pick) ends (Date.now() time).
      endsAt: 0,
      startedAt: 0,
      // Each turn so far: { word, drawer, got: [player ids] }.
      history: [],
      winners: [],
      winner: null,
    };
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(type, data = {}) {
    for (const fn of this.listeners) fn(type, data);
  }

  log(text, kind = 'info') {
    this.emit('log', { text, kind });
  }

  toast(text, kind = 'info') {
    this.emit('toast', { text, kind });
  }

  abort() {
    this.aborted = true;
    this.endTurn?.();
  }

  async sync(ms = 400) {
    if (this.aborted) throw new GameAborted();
    this.emit('state');
    if (this.view) await this.view.sync(this, ms);
    if (this.aborted) throw new GameAborted();
  }

  async ask(promise) {
    const result = await promise;
    if (this.aborted) throw new GameAborted();
    return result;
  }

  playerById(id) {
    return this.state.players.find((p) => p.id === id);
  }

  get drawer() {
    return this.state.drawer == null ? null : this.state.players[this.state.drawer];
  }

  get current() {
    return this.drawer;
  }

  note(line) {
    const { state } = this;
    state.feed.push({ no: ++this.feedNo, by: null, to: null, ...line });
    if (state.feed.length > FEED_KEEP) state.feed.shift();
  }

  async run() {
    const { state } = this;
    await this.sync(300);
    const n = state.players.length;
    for (let t = 1; t <= state.turns; t++) await this.playTurn(t, state.players[(t - 1) % n]);
    state.phase = 'over';
    state.drawer = null;
    const best = Math.max(...state.players.map((p) => p.score));
    state.winners = state.players.filter((p) => p.score === best);
    state.winner = state.winners[0];
    const names = listNames(state.winners.map((p) => p.name));
    this.log(`🏆 ${names} ${state.winners.length > 1 ? 'share the win' : verb(state.winner, 'wins', 'win')} with ${best} points.`, 'win');
    await this.sync(200);
    this.emit('gameover', { winner: state.winner, winners: state.winners });
    return state.winner;
  }

  // One turn: `drawer` picks a word and draws it while everyone else guesses.
  async playTurn(t, drawer) {
    const { state } = this;
    state.turn = t;
    state.drawer = drawer.id;
    state.word = null;
    state.revealed = [];
    state.ink = R.emptyInk();
    state.inkSeq = 0;
    state.got = [];
    for (const p of state.players) {
      p.guessed = false;
      p.gained = 0;
    }

    // The pick.
    state.phase = 'pick';
    // Bots (and a bot standing in for someone away) can only draw the words they know.
    state.choices = R.pickChoices(this.used, this.rng, { drawable: !!drawer.controller.needsDoodle });
    state.endsAt = Date.now() + this.pickMs;
    this.emit('turn', { player: drawer, what: 'pick' });
    await this.sync(200);
    const pickTimer = this.wait(this.pickMs);
    const picked = await this.ask(Promise.race([drawer.controller.chooseWord(this, drawer, state.choices), pickTimer.promise]));
    pickTimer.cancel();
    drawer.controller.stopWord?.(this, drawer);
    const i = Number.isInteger(picked) && picked >= 0 && picked < state.choices.length ? picked : Math.floor(this.rng() * state.choices.length);
    state.word = state.choices[i];
    state.choices = [];
    this.used.add(state.word);

    // The drawing, raced by the guessers.
    state.phase = 'draw';
    state.startedAt = Date.now();
    state.endsAt = this.drawMs ? state.startedAt + this.drawMs : 0;
    const guessers = state.players.filter((p) => p !== drawer);
    let over = false;
    let close;
    const closed = new Promise((resolve) => (close = resolve));
    this.endTurn = () => {
      over = true;
      close();
    };
    const timers = [];
    if (this.drawMs) {
      timers.push(setTimeout(this.endTurn, this.drawMs));
      // Letters given away as the time runs down.
      const count = R.hintCount(state.word);
      const order = [...state.word].map((c, j) => (c === ' ' ? -1 : j)).filter((j) => j >= 0);
      for (let h = 0; h < count; h++) {
        timers.push(setTimeout(() => {
          if (over) return;
          const left = order.filter((j) => !state.revealed.includes(j));
          if (left.length <= 1) return;
          state.revealed.push(left[Math.floor(this.rng() * left.length)]);
          this.emit('state');
        }, R.hintAt(h, count) * this.drawMs));
      }
    }
    this.log(`Turn ${t} of ${state.turns}: ${drawer.name} ${verb(drawer, 'is', 'are')} drawing.`, 'turn');
    this.note({ kind: 'drawing', by: drawer.id, text: `${drawer.name} ${verb(drawer, 'is', 'are')} drawing` });
    this.emit('state');
    this.emit('turn', { player: drawer, what: 'draw' });
    for (const p of guessers) this.emit('turn', { player: p, what: 'guess' });
    const drawing = Promise.resolve(drawer.controller.drawWord?.(this, drawer, { word: state.word, isOver: () => over || this.aborted, closed })).catch(() => {});
    const racing = guessers.map((p) => this.race(p, drawer, closed, () => over));
    await Promise.race([Promise.all(racing), closed]);
    for (const timer of timers) clearTimeout(timer);
    this.endTurn();
    this.endTurn = null;
    for (const p of guessers) p.controller.stopAnswer?.(this, p);
    await Promise.all(racing);
    await drawing;
    if (this.aborted) throw new GameAborted();

    // The reveal.
    state.phase = 'reveal';
    const got = state.got.length;
    drawer.gained = R.drawPoints(got, guessers.length);
    drawer.score += drawer.gained;
    state.history.push({ word: state.word, drawer: drawer.id, got: state.got.map((p) => p.id) });
    const word = state.word.toUpperCase();
    const who = !got ? 'Nobody got' : got === guessers.length ? (guessers.length === 1 ? `${guessers[0].name} got` : 'Everyone got') : `${listNames(state.got.map((p) => p.name))} got`;
    this.log(`${who} ${word}${drawer.gained ? ` · ${drawer.name} +${drawer.gained}` : ''}.`, got ? 'line' : 'info');
    this.note({ kind: 'info', text: `The word was ${state.word}` });
    await this.sync(3200);
  }

  // A pause that can be called off: { promise, cancel }.
  wait(ms) {
    let timer;
    const promise = new Promise((resolve) => (timer = setTimeout(() => resolve(null), ms)));
    return { promise, cancel: () => clearTimeout(timer) };
  }

  // `p` keeps guessing until they get it or the turn's over.
  async race(p, drawer, closed, isOver) {
    const { state } = this;
    let misses = 0;
    while (!isOver() && !p.guessed && misses < MAX_MISSES) {
      const raw = await Promise.race([p.controller.chooseAnswer(this, p), closed]);
      if (isOver() || this.aborted) return;
      const guess = R.normalize(raw).slice(0, 40);
      if (!guess) {
        misses++;
        continue;
      }
      misses = 0;
      if (guess === state.word) {
        p.guessed = true;
        const left = state.endsAt ? Math.max(0, state.endsAt - Date.now()) / this.drawMs : 0.5;
        p.gained = R.guessPoints(left, state.got.length);
        p.score += p.gained;
        state.got.push(p);
        this.note({ kind: 'got', by: p.id, points: p.gained, text: `${p.name} guessed it! +${p.gained}` });
        // Everyone's got it: the turn ends now.
        if (state.players.every((x) => x === drawer || x.guessed)) this.endTurn?.();
        else this.emit('state');
        return;
      }
      this.note({ kind: 'miss', by: p.id, text: guess });
      if (R.isClose(guess, state.word)) this.note({ kind: 'close', to: p.id, text: `${guess} is close!` });
      this.emit('state');
    }
  }

  // The drawer's pen: a batch of ops (rules.js), numbered `seq` online. Ignored unless
  // it's `playerId`'s turn to draw. Returns the ops that took effect.
  draw(playerId, ops, seq = 0) {
    const { state } = this;
    if (this.aborted || state.phase !== 'draw' || playerId !== state.drawer) return [];
    const done = R.applyOps(state.ink, R.cleanOps(ops));
    if (Number.isInteger(seq) && seq > state.inkSeq) state.inkSeq = seq;
    if (done.length) this.emit('strokes', { ops: done, seq: state.inkSeq, by: playerId });
    return done;
  }
}
