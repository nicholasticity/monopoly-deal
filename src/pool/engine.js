// 8-ball engine: owns state and runs the game. Same interface as the other engines
// (events, sync, ask, abort), so the view, server and HUD can drive it.
// Controllers answer chooseShot(game, me, { ballInHand }) with { dx, dy, power,
// spin?, cue? }: the cue ball's direction and power (0–1), where the cue strikes it
// ({ x, y } off centre, see physics.js), and with ball in hand where to put it. The
// engine runs the shot (physics.js) and keeps it in state.shot, so a view can replay it
// from the same positions while the engine waits for it to finish. Online, a player
// whose shot clock runs out answers { timeout: true }: a foul, so the turn passes with
// ball in hand (on the break, the next player breaks instead).
// mode 'sets' (rules.js): three to five players, each with their own set of balls.
import { GameAborted } from '../game/engine.js';
import { simulate, spinOf, STROKE_MS } from './physics.js';
import * as R from './rules.js';
import { planShot, placeCue } from './ai.js';

// Log grammar for a player named "You" (the human's default name).
const you = (p) => p.name === 'You';
const verb = (p, third, base) => (you(p) ? base : third);
const listNames = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const ballList = (ids) => listNames(ids.map((id) => `the ${id}`));
// After a shot, a moment before the next.
const SETTLE_MS = 700;

export class PoolGame {
  constructor({ players, view = null, rng = Math.random, firstPlayer = null, poolRules = '8ball' }) {
    this.kind = 'pool';
    this.view = view;
    this.rng = rng;
    this.aborted = false;
    this.listeners = new Set();
    const first = firstPlayer ?? Math.floor(rng() * players.length);
    const sets = poolRules === 'sets' && players.length >= 3 ? R.setsFor(players.length) : null;
    this.state = {
      kind: 'pool',
      // '8ball', or 'sets': each player for themselves, with a set each (sets[seat]).
      mode: sets ? 'sets' : '8ball',
      sets,
      // Own sets: who has lost on the 8.
      out: players.map(() => false),
      players: players.map((p, i) => ({
        id: i, name: p.name, isHuman: !!p.isHuman, controller: p.controller, team: sets ? i : R.teamOf(i),
      })),
      balls: sets ? R.rackSets(sets, rng) : R.rack(rng),
      // Each team's group, 'solids' or 'stripes'; null while the table is open.
      groups: [null, null],
      current: first,
      phase: 'setup',
      // Where the shooter may place the cue ball: 'kitchen' (the break), 'anywhere'
      // (after a foul) or null.
      ballInHand: 'kitchen',
      shots: 0,
      // The last shot: { no, from (the balls before it), dx, dy, power, spin, time (s) }.
      shot: null,
      // What the last shot did, for the status line.
      last: null,
      winners: [],
      winner: null,
      // 8-ball teams: where each team is in its own turn order (an index into its
      // players), so the teams alternate even when one has more players.
      turnAt: [0, 0],
    };
    if (!sets) this.startTurns();
  }

  // 8-ball: the first shooter's team carries on after them; the other team starts with
  // its first player after them round the table (as plain seat order would, when the
  // teams are even).
  startTurns() {
    const { state } = this;
    const first = state.current;
    const team = state.players[first].team;
    const mine = state.players.filter((p) => p.team === team);
    const theirs = state.players.filter((p) => p.team !== team);
    const after = theirs.findIndex((p) => p.id > first);
    state.turnAt[team] = (mine.findIndex((p) => p.id === first) + 1) % mine.length;
    state.turnAt[1 - team] = after < 0 ? 0 : after;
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

  // The players on a team ("Ann", or "Ann and Ben").
  teamNames(team) {
    return listNames(this.state.players.filter((p) => p.team === team).map((p) => p.name));
  }

  async run() {
    const { state } = this;
    await this.sync(300);
    this.log(`${this.current.name} ${verb(this.current, 'breaks', 'break')}.`, 'turn');
    while (state.phase !== 'over') await this.takeShot();
    const team = state.winners[0].team;
    state.winner = state.winners[0];
    const names = this.teamNames(team);
    this.log(`🏆 ${names} ${state.winners.length > 1 ? 'win' : verb(state.winner, 'wins', 'win')}!`, 'win');
    await this.sync(200);
    this.emit('gameover', { winner: state.winner, winners: state.winners });
    return state.winner;
  }

  // A shot, checked: a bad answer is played by the bot instead.
  async chooseShot(p) {
    const { state } = this;
    const hand = state.ballInHand;
    const shot = await this.ask(p.controller.chooseShot(this, p, { ballInHand: hand }));
    if (shot?.timeout) return { timeout: true };
    const ok = shot && Number.isFinite(shot.dx) && Number.isFinite(shot.dy) && (shot.dx !== 0 || shot.dy !== 0) && Number.isFinite(shot.power);
    const placed = !hand || (shot?.cue && Number.isFinite(shot.cue.x) && Number.isFinite(shot.cue.y) && R.canPlace(state.balls, shot.cue.x, shot.cue.y, hand));
    if (ok && placed) return { dx: shot.dx, dy: shot.dy, power: Math.max(0.03, Math.min(1, shot.power)), spin: spinOf(shot.spin), cue: hand ? shot.cue : null };
    const cue = hand ? (placed ? shot.cue : placeCue(this, p, hand, this.rng)) : null;
    return { ...planShot(this, p, cue, this.rng), cue };
  }

  // Out of time: a foul with no shot. The turn passes with ball in hand anywhere, or on
  // the break, the next player breaks.
  async timedOut(p) {
    const { state } = this;
    const brk = state.shots === 0;
    state.current = this.nextSeat();
    state.ballInHand = brk ? 'kitchen' : 'anywhere';
    const next = this.current;
    state.last = 'Foul: ran out of time';
    if (brk) {
      this.log(`${p.name} ${verb(p, 'runs', 'run')} out of time, so ${next.name} ${verb(next, 'breaks', 'break')}.`, 'warn');
      this.toast(`${p.name} ran out of time. ${next.name} ${verb(next, 'breaks', 'break')}.`, 'warn');
    } else {
      this.log(`Foul by ${p.name}: ran out of time. ${next.name} ${verb(next, 'has', 'have')} ball in hand.`, 'warn');
      this.toast(`Time’s up: foul by ${p.name}. Ball in hand for ${next.name}.`, 'warn');
    }
    await this.sync(0);
  }

  // Whose shot is next: round the table, skipping anyone out.
  nextSeat() {
    const { state } = this;
    if (state.mode === 'sets') return R.nextIn(state.current, state.out);
    // 8-ball: the other team, its next player in turn.
    const team = 1 - state.players[state.current].team;
    const members = state.players.filter((p) => p.team === team);
    if (!members.length) return state.current;
    const k = state.turnAt[team] % members.length;
    state.turnAt[team] = (k + 1) % members.length;
    return members[k].id;
  }

  async takeShot() {
    const { state } = this;
    const p = this.current;
    const team = p.team;
    state.phase = 'aim';
    this.emit('turn', { player: p, what: 'shot' });
    await this.sync(0);
    const chosen = await this.chooseShot(p);
    if (chosen.timeout) return this.timedOut(p);
    const { dx, dy, power, spin, cue } = chosen;
    const cueBall = state.balls.find((b) => b.id === 0);
    if (cue) Object.assign(cueBall, { x: cue.x, y: cue.y, potted: false });
    const brk = state.shots === 0;
    const before = state.balls.map((b) => ({ ...b }));
    const result = simulate(before, dx, dy, power, { spin });
    state.shots++;
    state.shot = { no: state.shots, from: before, dx, dy, power, spin, time: result.time };
    state.balls = result.balls;
    state.ballInHand = null;
    state.phase = 'shot';
    // The cue strikes, the balls roll, and a moment to see where they ended up.
    await this.sync(STROKE_MS + result.time * 1000 + SETTLE_MS);

    if (state.mode === 'sets') return this.afterSetShot(p, before, result, brk);
    const judged = R.judgeShot({ before, events: result.events, groups: state.groups, team, brk });
    const potted = result.events.pocketed.map((x) => x.id).filter((id) => id !== 0);
    const name = p.name;
    if (potted.length) this.log(`${name} ${verb(p, 'pots', 'pot')} ${ballList(potted)}.`, 'action');
    if (judged.respot8) {
      R.spot(state.balls, R.EIGHT);
      this.log('The 8 went down on the break, so it goes back on the spot.');
    }
    if (judged.assign) {
      state.groups = [judged.assign, R.otherGroup(judged.assign)];
      const mine = state.groups[team];
      this.log(`${this.teamNames(team)} ${state.players.filter((x) => x.team === team).length > 1 ? 'take' : verb(p, 'takes', 'take')} ${mine}.`, 'line');
    }
    if (judged.win || judged.lose) {
      const winTeam = judged.win ? team : 1 - team;
      state.winners = state.players.filter((x) => x.team === winTeam);
      state.phase = 'over';
      state.last = judged.win ? `${name} sank the 8` : `${name} lost on the 8${judged.why ? ` (${judged.why})` : ''}`;
      if (judged.lose) this.log(`${name} ${verb(p, 'pots', 'pot')} the 8 ${judged.foul ? `with a foul (${judged.why})` : 'too early'}, and ${this.teamNames(team)} lose.`, 'warn');
      return;
    }
    if (judged.foul) {
      state.current = this.nextSeat();
      state.ballInHand = 'anywhere';
      const next = this.current;
      state.last = `Foul: ${judged.why}`;
      this.log(`Foul by ${name}: ${judged.why}. ${next.name} ${verb(next, 'has', 'have')} ball in hand.`, 'warn');
      this.toast(`Foul: ${judged.why}. Ball in hand for ${next.name}.`, 'warn');
    } else if (judged.again) {
      state.last = `${name} potted ${ballList(potted)}`;
    } else {
      state.current = this.nextSeat();
      state.last = potted.length ? `${name} potted ${ballList(potted)}` : `${name} missed`;
    }
    await this.sync(0);
  }

  // Own sets: what the shot did. Potting yours keeps you at the table; a foul gives the
  // next player ball in hand; the 8 wins once your set is down, and puts you out if
  // it goes early or with a foul (your balls come off, the 8 goes back on its spot).
  async afterSetShot(p, before, result, brk) {
    const { state } = this;
    const set = state.sets[p.id];
    const judged = R.judgeSetShot({ before, events: result.events, set, brk });
    const potted = result.events.pocketed.map((x) => x.id).filter((id) => id !== 0);
    const name = p.name;
    if (potted.length) this.log(`${name} ${verb(p, 'pots', 'pot')} ${ballList(potted)}.`, 'action');
    if (judged.win) {
      state.winners = [p];
      state.phase = 'over';
      state.last = `${name} sank the 8`;
      return;
    }
    if (judged.respot8) {
      R.spot(state.balls, R.EIGHT);
      if (brk) this.log('The 8 went down on the break, so it goes back on the spot.');
    }
    if (judged.lose) {
      state.out[p.id] = true;
      for (const b of state.balls) if (set.includes(b.id)) b.potted = true;
      const why = judged.foul ? `with a foul (${judged.why})` : 'too early';
      this.log(`${name} ${verb(p, 'pots', 'pot')} the 8 ${why}, so ${verb(p, 'is', 'are')} out. The 8 goes back on the spot.`, 'warn');
      this.toast(`${name} ${verb(p, 'is', 'are')} out: the 8 went down ${why}.`, 'warn');
      const left = state.players.filter((x) => !state.out[x.id]);
      if (left.length === 1) {
        state.winners = left;
        state.phase = 'over';
        state.last = `${name} went out on the 8`;
        return;
      }
      state.current = this.nextSeat();
      state.ballInHand = 'anywhere';
      state.last = `${name} is out`;
      await this.sync(0);
      return;
    }
    // Someone else's set going down helps them: say when one is cleared that way.
    for (const q of state.players) {
      if (q === p || state.out[q.id]) continue;
      const s = state.sets[q.id];
      if (potted.some((id) => s.includes(id)) && !R.setLeft(state.balls, s)) this.log(`${q.name}’s balls are all down, so ${q.name} ${verb(q, 'is', 'are')} on the 8.`, 'line');
    }
    if (!R.setLeft(state.balls, set) && potted.some((id) => set.includes(id)) && !judged.foul) this.log(`${name} ${verb(p, 'is', 'are')} on the 8.`, 'line');
    if (judged.foul) {
      state.current = this.nextSeat();
      state.ballInHand = 'anywhere';
      const next = this.current;
      state.last = `Foul: ${judged.why}`;
      this.log(`Foul by ${name}: ${judged.why}. ${next.name} ${verb(next, 'has', 'have')} ball in hand.`, 'warn');
      this.toast(`Foul: ${judged.why}. Ball in hand for ${next.name}.`, 'warn');
    } else if (judged.again) {
      state.last = `${name} potted ${ballList(potted)}`;
    } else {
      state.current = this.nextSeat();
      state.last = potted.length ? `${name} potted ${ballList(potted)}` : `${name} missed`;
    }
    await this.sync(0);
  }
}
