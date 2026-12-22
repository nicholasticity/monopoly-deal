// Client-side copy of an online Doodle game, rebuilt from the server's snapshots, in
// the same shape as DoodleGame so its table view and human controller work on it.
//
// The drawing comes two ways: whole in each snapshot, and piece by piece in 'doodle'
// messages as the drawer's pen moves. The drawer's own pen shows at once: its batches
// wait in `pending` on top of what the server has confirmed, until the server's copy
// (a 'doodle' message or a snapshot with that batch number) has them.
import { MirrorGame } from './mirror.js';
import { applyOps, copyInk, emptyInk, maskWord } from '../doodle/rules.js';

export class DoodleMirror extends MirrorGame {
  constructor(seats, you) {
    super(seats, you);
    this.kind = 'doodle';
    this.base = emptyInk();
    this.pending = [];
    this.seq = 0;
    this.state = {
      players: this.state.players.map(({ id, memberId, name, isHuman, tag }) => ({
        id, memberId, name, isHuman, tag,
        score: 0, gained: 0, guessed: false,
      })),
      turn: 0,
      turns: 0,
      drawer: null,
      phase: 'setup',
      choices: [],
      word: null,
      mask: null,
      revealed: [],
      ink: emptyInk(),
      inkSeq: 0,
      feed: [],
      got: [],
      endsAt: 0,
      startedAt: 0,
      history: [],
      winners: [],
      winner: null,
    };
  }

  get current() {
    const { state } = this;
    return state.drawer == null ? null : state.players[state.drawer];
  }

  apply(snap) {
    const { state } = this;
    for (const sp of snap.players) {
      const p = state.players[sp.id];
      p.score = sp.score;
      p.gained = sp.gained;
      p.guessed = sp.guessed;
    }
    const newTurn = snap.turn !== state.turn;
    for (const key of ['turn', 'turns', 'drawer', 'phase', 'choices', 'word', 'mask', 'inkSeq', 'feed', 'history']) state[key] = snap[key];
    state.got = snap.got.map((id) => state.players[id]);
    // The server says how long is left; the clock runs on this computer's time.
    state.endsAt = snap.remaining ? Date.now() + snap.remaining : 0;
    state.startedAt = snap.length ? state.endsAt - snap.length : 0;
    state.winners = snap.winners.map((id) => state.players[id]);
    state.winner = state.winners[0] ?? null;
    this.base = copyInk(snap.ink);
    // After a reconnect, number our batches on from where the server is.
    this.seq = Math.max(this.seq, snap.inkSeq);
    // Our own batches the snapshot already has drop out; a new turn drops them all.
    this.pending = newTurn || state.drawer !== this.you || state.phase !== 'draw' ? [] : this.pending.filter((b) => b.seq > snap.inkSeq);
    this.redraw();
  }

  // A batch of the drawer's ops from the server.
  strokes(msg) {
    if (!Array.isArray(msg.ops)) return;
    applyOps(this.base, msg.ops);
    if (msg.by === this.you) this.pending = this.pending.filter((b) => b.seq > msg.seq);
    this.redraw();
  }

  // Our own pen, before the server has it. Returns the batch number to send it with.
  drawLocal(ops) {
    const seq = ++this.seq;
    this.pending.push({ seq, ops });
    this.redraw();
    return seq;
  }

  redraw() {
    const ink = this.pending.length ? copyInk(this.base) : this.base;
    for (const b of this.pending) applyOps(ink, b.ops);
    this.state.ink = ink;
  }

  // For the view: the blanks as this player sees them.
  get mask() {
    const { state } = this;
    return state.mask ?? (state.word ? maskWord(state.word, state.revealed) : null);
  }
}
