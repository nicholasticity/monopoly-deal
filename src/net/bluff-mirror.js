// Client-side copy of an online Bluff game. Only your own hand is face up, until
// a call turns the cards just played face up for everyone.
import { MirrorGame } from './mirror.js';

export class BluffMirror extends MirrorGame {
  constructor(seats, you) {
    super(seats, you);
    this.kind = 'bluff';
    this.state = {
      kind: 'bluff',
      players: this.state.players.map(({ id, memberId, name, isHuman, tag }) => ({
        id, memberId, name, isHuman, tag, hand: [],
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

  apply(snap) {
    for (const info of snap.cards) {
      const c = this.card(info.id);
      delete c.hidden;
      Object.assign(c, info);
    }
    const live = new Set();
    const ref = (id) => {
      live.add(id);
      return this.card(id);
    };
    const { state } = this;
    for (const sp of snap.players) {
      const p = state.players[sp.id];
      p.hand = sp.hand.map(ref);
    }
    state.pile = snap.pile.map(ref);
    state.lastPlay = snap.lastPlay && { playerId: snap.lastPlay.playerId, rank: snap.lastPlay.rank, cards: snap.lastPlay.cards.map(ref) };
    for (const key of ['rank', 'current', 'actor', 'phase', 'truthful', 'caller', 'lays', 'handSize']) state[key] = snap[key];
    state.winners = snap.winners.map((id) => state.players[id]);
    state.winner = state.winners[0] ?? null;
    for (const id of this.cards.keys()) if (!live.has(id)) this.cards.delete(id);
  }
}
