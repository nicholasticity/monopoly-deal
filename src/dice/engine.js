// Liar's dice engine. Each round everyone still in rolls their dice under a cup. The
// round's starter bids first; then, round the table, each player either tops the last
// bid or calls it a lie. A call lifts every cup and the dice are counted: a short bid
// costs the bidder a die, an honest one costs the caller a die. Whoever lost the die
// starts the next round (the next player on, if that was their last die). The last
// player with dice wins.
import { GameAborted } from '../game/engine.js';
import * as R from './rules.js';
import { decideMove } from './ai.js';

const you = (p) => p.name === 'You';
const verb = (p, third, base) => (you(p) ? base : third);
const owner = (p) => (you(p) ? 'your' : `${p.name}’s`);
// A table that somehow never settles is awarded after this many rounds (it can't: a
// die goes every round).
const MAX_ROUNDS = 200;

export class DiceGame {
  constructor({ players, view = null, rng = Math.random, ones = R.DEFAULT_ONES }) {
    this.kind = 'liarsdice';
    this.view = view;
    this.rng = rng;
    this.aborted = false;
    this.listeners = new Set();
    const key = R.onesOf(ones);
    this.state = {
      kind: 'liarsdice',
      players: players.map((p, i) => ({
        id: i, name: p.name, isHuman: !!p.isHuman, controller: p.controller,
        dice: [], count: R.START_DICE, out: false, bid: null,
      })),
      ones: key,
      wild: key === 'wild',
      round: 0,
      total: 0,
      current: 0,
      starter: 0,
      phase: 'setup',
      bid: null,
      bids: [],
      caller: null,
      loser: null,
      counted: null,
      winners: [],
      winner: null,
    };
  }

  get current() {
    return this.state.players[this.state.current];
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

  abort() {
    this.aborted = true;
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

  live() {
    return this.state.players.filter((p) => !p.out);
  }

  // The next player still in after seat `id`.
  nextLive(id) {
    const n = this.state.players.length;
    for (let i = 1; i <= n; i++) {
      const p = this.state.players[(id + i) % n];
      if (!p.out) return p;
    }
    return null;
  }

  async run() {
    const { state } = this;
    await this.sync(300);
    state.starter = Math.floor(this.rng() * state.players.length);
    this.log(`Everyone starts with ${R.START_DICE} dice. ${state.wild ? 'Ones are wild.' : 'Ones are plain.'}`, 'turn');
    while (this.live().length > 1 && state.round < MAX_ROUNDS) await this.playRound();
    const left = this.live();
    const winner = left.length === 1 ? left[0] : left.reduce((a, b) => (b.count > a.count ? b : a));
    await this.finish(winner);
    return winner;
  }

  async playRound() {
    const { state } = this;
    state.round += 1;
    state.phase = 'roll';
    state.bid = null;
    state.bids = [];
    state.caller = state.loser = state.counted = null;
    for (const p of state.players) {
      p.bid = null;
      p.dice = p.out ? [] : R.roll(p.count, this.rng);
    }
    state.total = this.live().reduce((s, p) => s + p.count, 0);
    state.current = state.starter;
    this.log(`Round ${state.round}: everyone rolls. ${state.total} dice on the table.`, 'turn');
    await this.sync(1100);

    state.phase = 'bid';
    let p = state.players[state.starter];
    for (;;) {
      state.current = p.id;
      this.emit('turn', { player: p, what: 'bid' });
      await this.sync(0);
      const prev = state.bid;
      const opts = { wild: state.wild, total: state.total };
      let move = R.parseMove(await this.ask(p.controller.chooseDiceBid(this, p)), prev, opts);
      if (!move) move = R.parseMove(decideMove({ mine: p.dice, total: state.total, prev, wild: state.wild, rng: this.rng }), prev, opts) ?? { liar: true };
      if (move.liar) {
        await this.call(p);
        return;
      }
      state.bid = { ...move.bid, by: p.id };
      state.bids.push(state.bid);
      p.bid = state.bid;
      this.log(`${p.name} ${verb(p, 'bids', 'bid')} ${R.bidText(state.bid)}.`, 'action');
      // The turn shows as passed on while the bid settles.
      p = this.nextLive(p.id);
      state.current = p.id;
      await this.sync(450);
    }
  }

  // `caller` calls the last bid a lie: every cup comes up and the dice are counted.
  async call(caller) {
    const { state } = this;
    const bid = state.bid;
    const bidder = state.players[bid.by];
    state.caller = caller.id;
    this.log(`${caller.name} ${verb(caller, 'calls', 'call')} liar on ${owner(bidder)} ${R.bidText(bid)}!`, 'warn');
    await this.sync(700);
    const counted = this.live().reduce((s, p) => s + R.countFace(p.dice, bid.face, state.wild), 0);
    const honest = counted >= bid.qty;
    const loser = honest ? caller : bidder;
    state.phase = 'reveal';
    state.counted = counted;
    state.loser = loser.id;
    const ones = state.wild && bid.face !== 1 ? ', ones included' : '';
    const there = `There ${counted === 1 ? 'is' : 'are'} ${counted} ${R.faceWord(bid.face, counted)}${ones}.`;
    this.log(`${there} ${honest ? `The bid stands: ${loser.name} ${verb(loser, 'loses', 'lose')} a die.` : `Short! ${loser.name} ${verb(loser, 'loses', 'lose')} a die.`}`, honest ? 'info' : 'warn');
    await this.sync(3800);

    loser.count -= 1;
    for (const p of state.players) p.dice = [];
    if (!loser.count) {
      loser.out = true;
      this.log(`${loser.name} ${verb(loser, 'is', 'are')} out of dice.`, 'warn');
    }
    state.starter = loser.out ? this.nextLive(loser.id)?.id ?? loser.id : loser.id;
    state.phase = 'between';
    state.total = this.live().reduce((s, p) => s + p.count, 0);
    await this.sync(300);
  }

  async finish(winner) {
    const { state } = this;
    state.phase = 'over';
    state.current = winner.id;
    state.winners = [winner];
    state.winner = winner;
    this.log(`🏆 ${winner.name} ${verb(winner, 'wins', 'win')}: the last one with dice.`, 'win');
    await this.sync(200);
    this.emit('gameover', { winner, winners: state.winners });
  }
}
