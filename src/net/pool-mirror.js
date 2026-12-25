// Client-side copy of an online 8-ball game, rebuilt from the server's snapshots, in
// the same shape as PoolGame's state so its table view and human controller work on
// it. Nothing is hidden in pool; state.shot lets the view replay each shot.
import { MirrorGame } from './mirror.js';

export class PoolMirror extends MirrorGame {
  constructor(seats, you) {
    super(seats, you);
    this.kind = 'pool';
    this.state = {
      kind: 'pool',
      mode: '8ball',
      sets: null,
      out: this.state.players.map(() => false),
      players: this.state.players.map(({ id, memberId, name, isHuman, tag }) => ({ id, memberId, name, isHuman, tag, team: id % 2 })),
      balls: [],
      groups: [null, null],
      current: 0,
      phase: 'setup',
      ballInHand: null,
      shots: 0,
      shot: null,
      last: null,
      winners: [],
      winner: null,
    };
  }

  apply(snap) {
    const { state } = this;
    // Own sets: everyone is their own side.
    if (snap.mode === 'sets' && state.mode !== 'sets') for (const p of state.players) p.team = p.id;
    state.mode = snap.mode ?? '8ball';
    state.sets = snap.sets ?? null;
    state.out = snap.out ?? state.players.map(() => false);
    for (const key of ['balls', 'groups', 'current', 'phase', 'ballInHand', 'shots', 'shot', 'last']) state[key] = snap[key];
    state.winners = snap.winners.map((id) => state.players[id]);
    state.winner = state.winners[0] ?? null;
  }
}
