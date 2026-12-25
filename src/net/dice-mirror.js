// Client-side copy of an online Liar's dice game, in the same shape as DiceGame so its
// table view and human controller work on it. Other players' dice arrive only once a
// call lifts the cups; until then they're just a count.
import { MirrorGame } from './mirror.js';

export class DiceMirror extends MirrorGame {
  constructor(seats, you) {
    super(seats, you);
    this.kind = 'liarsdice';
    this.state = {
      kind: 'liarsdice',
      players: this.state.players.map(({ id, memberId, name, isHuman, tag }) => ({
        id, memberId, name, isHuman, tag,
        dice: [], count: 0, out: false, bid: null,
      })),
      ones: 'wild',
      wild: true,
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

  apply(snap) {
    const { state } = this;
    for (const sp of snap.players) {
      const p = state.players[sp.id];
      p.dice = sp.dice ?? [];
      p.count = sp.count;
      p.out = sp.out;
      p.bid = sp.bid;
    }
    for (const key of ['ones', 'wild', 'round', 'total', 'current', 'starter', 'phase', 'bid', 'bids', 'caller', 'loser', 'counted']) state[key] = snap[key];
    state.winners = snap.winners.map((id) => state.players[id]);
    state.winner = state.winners[0] ?? null;
  }
}
