// Client-side copy of an online Literature game. Only your own hand is face up.
// A card just handed over is face up for a moment (shown). Questions and the
// half-suits already scored are public.
import { MirrorGame } from './mirror.js';
import { teamOf } from '../literature/rules.js';

export class LiteratureMirror extends MirrorGame {
  constructor(seats, you) {
    super(seats, you);
    this.kind = 'literature';
    this.state = {
      kind: 'literature',
      players: this.state.players.map(({ id, memberId, name, isHuman, tag }) => ({
        id, memberId, name, isHuman, tag, hand: [], team: teamOf(id),
      })),
      books: [],
      questions: [],
      scores: [0, 0],
      shown: null,
      forced: null,
      dealer: 0,
      current: 0,
      phase: 'setup',
      handSize: seats.length === 8 ? 6 : 8,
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
      p.team = sp.team;
    }
    state.shown = snap.shown == null ? null : ref(snap.shown);
    state.books = snap.books;
    state.questions = snap.questions;
    state.scores = snap.scores;
    for (const key of ['forced', 'dealer', 'current', 'phase', 'handSize']) state[key] = snap[key];
    state.winners = snap.winners.map((id) => state.players[id]);
    state.winner = state.winners[0] ?? null;
    for (const id of this.cards.keys()) if (!live.has(id)) this.cards.delete(id);
  }
}
