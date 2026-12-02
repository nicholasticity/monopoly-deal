// Bluff engine. The whole deck is dealt. The ace of spades leads and the call is
// aces, then twos, and on through the kings and back. A turn lays 1–4 cards face
// down as that rank. Each other player, from the left, may call bluff or pass.
// The caller picks up the pile when the cards really were that rank; the player
// who laid them picks it up when they were not. First to play their last card
// without being caught wins.
import { GameAborted } from '../game/engine.js';
import * as R from './rules.js';
import { decideLay, decideCall } from './ai.js';

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const you = (p) => p.name === 'You';
const verb = (p, third, base) => (you(p) ? base : third);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// A hand that never quite empties (everyone always caught) is awarded after this many lays.
const MAX_LAYS = 800;

export class BluffGame {
  constructor({ players, view = null, rng = Math.random }) {
    this.kind = 'bluff';
    this.view = view;
    this.rng = rng;
    this.aborted = false;
    this.listeners = new Set();
    const deck = R.buildDeck();
    this.allCards = deck.slice();
    this.state = {
      kind: 'bluff',
      players: players.map((p, i) => ({
        id: i, name: p.name, isHuman: !!p.isHuman, controller: p.controller, hand: [],
      })),
      pile: [],
      lastPlay: null,
      rank: 14,
      current: 0,
      actor: null,
      phase: 'setup',
      truthful: null,
      caller: null,
      lays: 0,
      handSize: 13,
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

  async run() {
    const { state } = this;
    await this.sync(300);
    shuffle(this.allCards, this.rng);
    const hands = R.dealAll(this.allCards, state.players.length);
    state.players.forEach((p, i) => {
      p.hand = hands[i];
      R.sortHand(p.hand);
    });
    state.current = state.actor = R.leader(hands);
    state.rank = 14;
    state.phase = 'deal';
    const lead = this.current;
    this.log(`${lead.name} ${verb(lead, 'has', 'have')} the Ace of Spades and ${verb(lead, 'leads', 'lead')}. The call is Aces.`, 'turn');
    await this.sync(500);

    while (state.phase !== 'over') {
      if (state.lays >= MAX_LAYS) {
        const fewest = Math.min(...state.players.map((p) => p.hand.length));
        await this.finish(state.players.find((p) => p.hand.length === fewest));
        break;
      }
      await this.lay(this.current);
    }
    return state.winner;
  }

  async lay(player) {
    const { state } = this;
    state.phase = 'play';
    state.current = player.id;
    state.actor = player.id;
    state.caller = null;
    state.truthful = null;
    state.lastPlay = null;
    this.emit('turn', { player, what: 'lay' });
    this.emit('state');
    const ids = await this.ask(player.controller.layCards(this, player));
    const cards = R.takePlay(player.hand, ids?.cards) ?? R.takePlay(player.hand, decideLay(player.hand, state.rank, this.rng));
    for (const c of cards) player.hand.splice(player.hand.indexOf(c), 1);
    state.pile.push(...cards);
    state.lastPlay = { playerId: player.id, cards, rank: state.rank };
    state.lays += 1;
    const call = R.rankPlural(state.rank);
    this.log(`${player.name} ${verb(player, 'plays', 'play')} ${plural(cards.length, 'card')} as ${call}.`);
    await this.sync(380);

    const caller = await this.challenges(player);
    const truthful = R.isTruthful(cards, state.rank);
    state.truthful = truthful;
    state.caller = caller?.id ?? null;
    state.phase = 'reveal';
    if (caller) {
      const caught = !truthful;
      this.log(
        caught
          ? `Bluff! ${player.name} ${verb(player, 'was', 'were')} not holding ${call}. ${player.name} ${verb(player, 'picks', 'pick')} up the pile.`
          : `${R.cardsName(cards)}: they really are ${call}. ${caller.name} ${verb(caller, 'picks', 'pick')} up the pile.`,
        caught ? 'warn' : 'line',
      );
    }
    await this.sync(caller ? 1100 : 280);

    if (caller) {
      const taker = R.pileTaker(truthful) === 'caller' ? caller : player;
      taker.hand.push(...state.pile.splice(0));
      R.sortHand(taker.hand);
    }
    state.lastPlay = null;
    if (!player.hand.length) {
      await this.finish(player);
      return;
    }
    state.rank = R.nextRank(state.rank);
    state.phase = 'play';
    state.current = (player.id + 1) % state.players.length;
    await this.sync(240);
  }

  // The first player to call, or null when everyone passes. Asked from the left.
  async challenges(actor) {
    const { state } = this;
    const n = state.players.length;
    state.phase = 'call';
    for (let i = 1; i < n; i++) {
      const p = state.players[(actor.id + i) % n];
      if (!p.hand.length) continue;
      state.current = p.id;
      this.emit('turn', { player: p, what: 'doubt' });
      this.emit('state');
      let call = await this.ask(p.controller.callBluff(this, p));
      if (typeof call !== 'boolean') call = decideCall(p.hand, state.lastPlay.cards.length, state.lastPlay.rank, this.rng);
      if (call) {
        this.log(`${p.name} ${verb(p, 'calls', 'call')} bluff!`, 'turn');
        return p;
      }
    }
    return null;
  }

  async finish(winner) {
    const { state } = this;
    state.phase = 'over';
    state.current = winner.id;
    state.winners = [winner];
    state.winner = winner;
    this.log(`🏆 ${winner.name} ${verb(winner, 'wins', 'win')} — no cards left.`, 'win');
    await this.sync(200);
    this.emit('gameover', { winner, winners: state.winners });
  }
}
