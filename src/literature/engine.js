// Literature engine. Six players (or eight) sit alternately in two teams. The
// dealer asks first. A question names one card of a half-suit you already hold a
// card of, and it is asked of one opponent. They hand it over face up and you ask
// again, or they do not have it and the turn becomes theirs. A claim names the
// teammate who holds each card of a half-suit. The right seats score it; the right
// team in the wrong seats sets it aside; a card on the other team gives it to them.
// When one team has no cards left, the other team claims whatever remains.
import { GameAborted } from '../game/engine.js';
import * as R from './rules.js';
import { decideLiterature, decideSeat } from './ai.js';

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const you = (p) => p.name === 'You';
const verb = (p, third, base) => (you(p) ? base : third);
const listNames = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export class LiteratureGame {
  constructor({ players, view = null, rng = Math.random }) {
    if (!R.tableSize(players.length)) throw new Error('Literature is for 6 or 8 players');
    this.kind = 'literature';
    this.view = view;
    this.rng = rng;
    this.aborted = false;
    this.listeners = new Set();
    const deck = R.buildDeck();
    this.allCards = deck.slice();
    const dealer = Math.floor(rng() * players.length);
    this.state = {
      kind: 'literature',
      players: players.map((p, i) => ({
        id: i, name: p.name, isHuman: !!p.isHuman, controller: p.controller,
        hand: [], team: R.teamOf(i),
      })),
      books: [],
      questions: [],
      scores: [0, 0],
      shown: null,
      forced: null,
      dealer,
      current: dealer,
      phase: 'setup',
      handSize: players.length === 8 ? 6 : 8,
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

  toast(text, kind = 'info') {
    this.emit('toast', { text, kind });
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

  cardByKey(key) {
    return this.allCards.find((c) => c.key === key) ?? null;
  }

  teamCards(team) {
    return this.state.players.filter((p) => p.team === team).reduce((n, p) => n + p.hand.length, 0);
  }

  async run() {
    const { state } = this;
    await this.sync(300);
    const deck = shuffle(this.allCards.slice(), this.rng);
    state.players.forEach((p) => (p.hand = []));
    deck.forEach((card, i) => state.players[i % state.players.length].hand.push(card));
    for (const p of state.players) R.sortHand(p.hand);
    const dealer = state.players[state.dealer];
    state.phase = 'deal';
    state.current = dealer.id;
    this.log(`${dealer.name} ${verb(dealer, 'deals', 'deal')}. Teams sit alternately: ${R.TEAM_NAMES[0]} and ${R.TEAM_NAMES[1]}.`, 'turn');
    this.log(`${dealer.name} ${verb(dealer, 'asks', 'ask')} first.`);
    await this.sync(560);

    for (let guard = 0; state.books.length < R.HALVES.length && state.phase !== 'over' && guard < 600; guard++) {
      const before = state.books.length;
      if (!(await this.opening())) break;
      if (state.forced) {
        await this.forceClaims(this.current);
        if (state.books.length === before) break;
        continue;
      }
      await this.turn(this.current);
    }
    if (state.phase !== 'over') await this.finish();
    return state.winner;
  }

  // Endgame, or a player with no cards handing the turn to a teammate. False once the game is over.
  async opening() {
    const { state } = this;
    if (state.books.length >= R.HALVES.length) return false;
    const mine = this.current.team;
    const ours = this.teamCards(mine);
    const theirs = this.teamCards(1 - mine);
    if (!ours && !theirs) return false;
    if (!theirs && ours) {
      state.forced = 'end';
      const claimer = this.current.hand.length ? this.current : await this.handOff(this.current, true);
      if (!claimer) return false;
      state.current = claimer.id;
      return true;
    }
    if (!ours && theirs) {
      state.forced = 'end';
      const claimer = await this.pickOpponent(this.current);
      if (!claimer) return false;
      state.current = claimer.id;
      return true;
    }
    if (!this.current.hand.length) {
      const next = await this.handOff(this.current, true);
      if (!next) return false;
      state.current = next.id;
    }
    state.forced = null;
    return true;
  }

  async turn(player) {
    const { state } = this;
    state.phase = 'ask';
    state.current = player.id;
    state.forced = null;
    this.emit('turn', { player, what: 'lit' });
    this.emit('state');
    const move = this.normalize(player, await this.ask(player.controller.chooseLiterature(this, player)));
    if (move.type === 'claim') await this.claim(player, move.half, move.holders);
    else if (move.type === 'ask') await this.question(player, move);
    else await this.pass(player);
  }

  normalize(player, move) {
    if (move?.type === 'ask') {
      const card = this.cardByKey(`${move.suit}-${move.rank}`);
      const target = this.playerById(move.target);
      if (card && target && R.validAsk(player.hand, target.hand, card, target.team === player.team)) {
        return { type: 'ask', target: target.id, suit: card.suit, rank: card.rank, key: card.key };
      }
    }
    if (move?.type === 'claim' && R.halfByKey[move.half] && !this.state.books.some((b) => b.key === move.half)) {
      return { type: 'claim', half: move.half, holders: move.holders ?? {} };
    }
    if (move?.type === 'pass') return { type: 'pass' };
    return decideLiterature(this.state, player, this.rng);
  }

  async question(player, move) {
    const { state } = this;
    const target = this.playerById(move.target);
    const card = target.hand.find((c) => c.key === move.key);
    const name = R.cardName(this.cardByKey(move.key));
    this.log(`${player.name} ${verb(player, 'asks', 'ask')} ${target.name} for the ${name}.`);
    if (card) {
      target.hand.splice(target.hand.indexOf(card), 1);
      player.hand.push(card);
      R.sortHand(player.hand);
      state.shown = card;
      state.questions.push({ asker: player.id, target: target.id, suit: card.suit, rank: card.rank, key: card.key, hit: true });
      this.log(`${target.name} ${verb(target, 'has', 'have')} it. ${player.name} ${verb(player, 'keeps', 'keep')} the turn.`, 'line');
      await this.sync(720);
      state.shown = null;
      await this.sync(280);
      return;
    }
    state.questions.push({ asker: player.id, target: target.id, suit: move.suit, rank: move.rank, key: move.key, hit: false });
    this.log(`${target.name} ${verb(target, 'does', 'do')} not. The turn passes to ${target.name}.`);
    state.current = target.id;
    await this.sync(420);
  }

  async claim(player, half, holders) {
    const { state } = this;
    const spec = R.halfByKey[half];
    const judged = R.judgeClaim(half, holders, state.players, player.team);
    if (!judged) return;
    const name = R.halfName(spec);
    let winner = null;
    if (judged.result === 'team') {
      winner = player.team;
      state.scores[winner] += 1;
      this.log(`${player.name} ${verb(player, 'claims', 'claim')} ${name}, and the seats are right. ${R.TEAM_NAMES[winner]} scores it.`, 'line');
    } else if (judged.result === 'opponents') {
      winner = 1 - player.team;
      state.scores[winner] += 1;
      this.log(`${player.name} ${verb(player, 'claims', 'claim')} ${name}, but the other team holds a card of it. ${R.TEAM_NAMES[winner]} scores it.`, 'warn');
    } else {
      this.log(`${player.name} ${verb(player, 'claims', 'claim')} ${name}, but a card is in the wrong seat. It is set aside.`, 'warn');
    }
    const where = spec.cards.map((key) => {
      const who = state.players[judged.located.get(key)];
      return `${R.cardName(this.cardByKey(key))} ${who.name}`;
    });
    this.log(`Shown: ${where.join(', ')}.`);
    for (const p of state.players) p.hand = p.hand.filter((c) => R.halfOf(c) !== half);
    state.books.push({ key: half, suit: spec.suit, band: spec.band, result: judged.result, winner, by: player.id });
    state.phase = 'claim';
    await this.sync(900);
    if (!player.hand.length && this.teamCards(player.team)) {
      const next = await this.handOff(player, true);
      if (next) state.current = next.id;
    }
  }

  async pass(player) {
    this.log(`${player.name} ${verb(player, 'passes', 'pass')} the turn.`);
    const next = this.nextWithCards(player.id);
    if (next) this.state.current = next.id;
    await this.sync(280);
  }

  nextWithCards(from) {
    const { players } = this.state;
    for (let i = 1; i <= players.length; i++) {
      const p = players[(from + i) % players.length];
      if (p.hand.length) return p;
    }
    return null;
  }

  // A player with no cards chooses a teammate who still has some.
  async handOff(player, sameTeam) {
    const ids = this.state.players.filter((p) => p !== player && p.hand.length && (!sameTeam || p.team === player.team)).map((p) => p.id);
    if (!ids.length) return null;
    if (ids.length === 1) return this.playerById(ids[0]);
    this.state.phase = 'seat';
    this.state.current = player.id;
    this.emit('turn', { player, what: 'seat' });
    this.emit('state');
    let id = await this.ask(player.controller.chooseSeat(this, player, ids));
    if (!ids.includes(id)) id = decideSeat(this.state, ids, this.rng);
    const next = this.playerById(id);
    this.log(`${player.name} ${verb(player, 'gives', 'give')} the turn to ${next.name}.`);
    return next;
  }

  async pickOpponent(player) {
    const ids = this.state.players.filter((p) => p.team !== player.team && p.hand.length).map((p) => p.id);
    if (!ids.length) return null;
    if (ids.length === 1) return this.playerById(ids[0]);
    this.state.phase = 'seat';
    this.state.current = player.id;
    this.emit('turn', { player, what: 'seat' });
    this.emit('state');
    let id = await this.ask(player.controller.chooseSeat(this, player, ids));
    if (!ids.includes(id)) id = decideSeat(this.state, ids, this.rng);
    const next = this.playerById(id);
    this.log(`${R.TEAM_NAMES[player.team]} is out of cards. ${player.name} ${verb(player, 'chooses', 'choose')} ${next.name} to claim what is left.`);
    return next;
  }

  // The player names every remaining half-suit, one after another, with no more questions.
  async forceClaims(player) {
    const { state } = this;
    const left = R.HALVES.filter((h) => !state.books.some((b) => b.key === h.key));
    this.log(`${player.name} must claim the remaining ${left.length === 1 ? 'half-suit' : 'half-suits'}.`, 'turn');
    for (const half of left) {
      if (state.books.some((b) => b.key === half.key)) continue;
      state.forced = half.key;
      state.phase = 'forced';
      state.current = player.id;
      if (!player.hand.length && this.teamCards(player.team)) {
        const next = await this.handOff(player, true);
        if (next) player = next;
        state.current = player.id;
      }
      this.emit('turn', { player, what: 'forced' });
      this.emit('state');
      let move = this.normalize(player, await this.ask(player.controller.chooseLiterature(this, player)));
      if (move.type !== 'claim' || move.half !== half.key) move = { ...decideLiterature(state, player, this.rng), half: half.key };
      if (move.type !== 'claim') move = decideLiterature({ ...state, forced: half.key }, player, this.rng);
      await this.claim(player, half.key, move.holders);
    }
    state.forced = null;
  }

  async finish() {
    const { state } = this;
    state.phase = 'over';
    state.forced = null;
    const best = Math.max(...state.scores);
    const teams = state.scores.map((s, i) => (s === best ? i : -1)).filter((i) => i >= 0);
    state.winners = state.players.filter((p) => teams.includes(p.team));
    state.winner = state.winners[0];
    const score = `${R.TEAM_NAMES[0]} ${state.scores[0]}, ${R.TEAM_NAMES[1]} ${state.scores[1]}`;
    const names = teams.map((t) => R.TEAM_NAMES[t]);
    this.log(`🏆 ${listNames(names)} ${names.length > 1 ? 'tie' : 'wins'} on half-suits: ${score}.`, 'win');
    await this.sync(200);
    this.emit('gameover', { winner: state.winner, winners: state.winners });
  }
}
