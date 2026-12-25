// 8-ball rules: the rack, whose balls are whose, and what a shot means. Balls 1–7 are
// solids, 9–15 stripes, 8 the eight ball, 0 the cue ball. Two players, or two teams
// (seats 0, 2, 4… against 1, 3, 5…, up to 4 v 4, one team a player bigger when the
// number is odd); the teams take turns, teammates in turn, and a team shares a group.
// House rules where tournaments differ: no called pockets, ball in hand anywhere after
// any foul, and an 8 potted on the break is put back.
import { LENGTH, WIDTH, R, fits } from './physics.js';

export const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
export const STRIPES = [9, 10, 11, 12, 13, 14, 15];
export const EIGHT = 8;
export const GROUPS = { solids: SOLIDS, stripes: STRIPES };
export const groupOf = (id) => (id >= 1 && id <= 7 ? 'solids' : id >= 9 ? 'stripes' : null);
export const otherGroup = (g) => (g === 'solids' ? 'stripes' : 'solids');

// The head string: the cue ball starts (and is placed for the break) behind it.
export const HEAD_STRING = LENGTH / 4;
export const FOOT_SPOT = { x: (3 * LENGTH) / 4, y: WIDTH / 2 };
export const HEAD_SPOT = { x: HEAD_STRING, y: WIDTH / 2 };

export const teamOf = (seat) => seat % 2;
// How many play: everyone, two to eight, as two teams round the table (seats 0, 2, 4…
// against 1, 3, 5…). With an odd number the first team has one more: 2 v 1, 3 v 2 and so on.
export const MAX_POOL = 8;
export const seatsFor = (count) => Math.max(2, Math.min(count, MAX_POOL));
// Each team's size for `count` players: [team 0's, team 1's].
export const teamSizes = (count) => [Math.ceil(count / 2), Math.floor(count / 2)];

const SQRT3 = 1.7320508075688772;

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// The triangle, apex on the foot spot: the 8 in the middle of the third row, a solid
// and a stripe in the back corners, the rest at random. The cue ball on the head spot.
export function rack(rng = Math.random) {
  const gap = 0.0002;
  const spots = [];
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++) {
      spots.push({ x: FOOT_SPOT.x + row * (R * SQRT3 + gap), y: FOOT_SPOT.y + (k - row / 2) * (2 * R + gap), row, k });
    }
  }
  const solid = SOLIDS[Math.floor(rng() * 7)];
  const stripe = STRIPES[Math.floor(rng() * 7)];
  const [left, right] = rng() < 0.5 ? [solid, stripe] : [stripe, solid];
  const rest = shuffle([...SOLIDS, ...STRIPES].filter((id) => id !== solid && id !== stripe), rng);
  const balls = [{ id: 0, x: HEAD_SPOT.x, y: HEAD_SPOT.y, potted: false }];
  for (const s of spots) {
    const id = s.row === 2 && s.k === 1 ? EIGHT : s.row === 4 && s.k === 0 ? left : s.row === 4 && s.k === 4 ? right : rest.pop();
    balls.push({ id, x: s.x, y: s.y, potted: false });
  }
  return balls.sort((a, b) => a.id - b.id);
}

// Where the cue ball may go with ball in hand: 'kitchen' (behind the head string, for
// the break) or 'anywhere'.
export function canPlace(balls, x, y, where) {
  if (where === 'kitchen' && x > HEAD_STRING) return false;
  return fits(balls, x, y, 0);
}

// Puts a ball back on the foot spot, or the nearest free place behind it.
export function spot(balls, id) {
  const b = balls.find((x) => x.id === id);
  for (let x = FOOT_SPOT.x; x < LENGTH - R; x += R / 2) {
    if (fits(balls, x, FOOT_SPOT.y, id)) {
      Object.assign(b, { x, y: FOOT_SPOT.y, potted: false });
      return;
    }
  }
  Object.assign(b, { x: FOOT_SPOT.x, y: FOOT_SPOT.y, potted: false });
}

export const ballsLeft = (balls, group) => balls.filter((b) => !b.potted && GROUPS[group].includes(b.id)).length;

// The balls a team may hit first: their group, the 8 once that's cleared, or (table
// open) anything but the 8.
export function targets(balls, group) {
  if (!group) return balls.filter((b) => !b.potted && b.id !== 0 && b.id !== EIGHT).map((b) => b.id);
  const mine = balls.filter((b) => !b.potted && GROUPS[group].includes(b.id)).map((b) => b.id);
  return mine.length ? mine : [EIGHT];
}

// What a shot means. `before`: the balls as they were; `groups`: [team 0's, team 1's]
// group (null while the table is open); `team`: who shot; `brk`: the break.
// Returns { foul, why, win, lose, again (shoots again), assign (team 0's group, if the
// shot decided them), respot8 (on the break) }.
export function judgeShot({ before, events, groups, team, brk }) {
  const group = groups[team];
  const potted = events.pocketed.map((p) => p.id);
  const scratch = potted.includes(0);
  const eight = potted.includes(EIGHT);
  const objects = potted.filter((id) => id !== 0 && id !== EIGHT);
  const legal = targets(before, group);
  const onEight = legal.length === 1 && legal[0] === EIGHT;
  let why = null;
  if (scratch) why = 'scratch';
  else if (events.first == null) why = 'no ball hit';
  else if (!brk && !legal.includes(events.first)) why = events.first === EIGHT ? 'hit the 8 first' : 'hit the wrong ball first';
  else if (!brk && !potted.length && !events.rail) why = 'no ball hit a cushion';
  const foul = !!why;

  // The 8 on the break goes back on the spot; otherwise it ends the game.
  if (eight && brk) return { foul, why, win: false, lose: false, again: !foul && objects.length > 0, assign: null, respot8: true };
  if (eight) {
    const win = onEight && !foul;
    return { foul, why, win, lose: !win, again: false, assign: null, respot8: false };
  }
  // An open table is decided by the first ball potted legally (never on the break).
  let assign = null;
  let mine = group;
  if (!group && !brk && !foul && objects.length) {
    mine = groupOf(objects[0]);
    assign = team === 0 ? mine : otherGroup(mine);
  }
  const again = !foul && (brk ? objects.length > 0 : objects.some((id) => groupOf(id) === mine));
  return { foul, why, win: false, lose: false, again, assign, respot8: false };
}

// ---------- Own sets: three to five players, each for themselves ----------
// A party version of 8-ball (as in "3-player 8-ball"): the object balls are shared out
// in equal sets, one per player, each set its own colour. You may only hit your own set
// first, potting one of yours keeps you at the table, and once your set is down you
// shoot the 8 to win. Pot the 8 early or with a foul and you're out (the 8 goes back on
// the spot); the last one left wins too. Balls of someone else's set that you pot stay
// down, which helps them. No 16th or 17th ball comes with a real set, so this rack
// makes up the extras, five each for three players, four for four, three for five.

export const SET_PLAYERS = [3, 4, 5];
// One colour per seat, picked to stand apart from each other, from the blue cloth and
// from the white cue ball and black 8 on a small screen.
export const SET_COLORS = ['#e8322e', '#f6c615', '#1fb24a', '#a24bf0', '#ff8a1e'];
export const SET_NAMES = ['Red', 'Yellow', 'Green', 'Purple', 'Orange'];
export const setSize = (n) => (n <= 3 ? 5 : n === 4 ? 4 : 3);
// Each seat's balls: ids 1–7 and 9 upwards in order (8 stays the 8).
export function setsFor(n) {
  const size = setSize(n);
  const ids = [];
  for (let id = 1; ids.length < n * size; id++) if (id !== EIGHT) ids.push(id);
  return Array.from({ length: n }, (_, k) => ids.slice(k * size, (k + 1) * size));
}
// Whose set a ball is in (a seat), or -1.
export const ownerOf = (sets, id) => sets.findIndex((s) => s.includes(id));

// The triangle as usual with the 8 in its middle, the sets mixed at random, and the
// odd ball or two over fifteen in a sixth row behind it.
export function rackSets(sets, rng = Math.random) {
  const gap = 0.0002;
  const spots = [];
  for (let row = 0; row < 6; row++) {
    for (let k = 0; k <= row; k++) spots.push({ x: FOOT_SPOT.x + row * (R * SQRT3 + gap), y: FOOT_SPOT.y + (k - row / 2) * (2 * R + gap), row, k });
  }
  const ids = shuffle(sets.flat(), rng);
  const eight = spots.find((s) => s.row === 2 && s.k === 1);
  // The fifteen triangle spots first, then the back row from its middle out.
  const back = spots.filter((s) => s.row === 5).sort((a, b) => Math.abs(a.k - 2.5) - Math.abs(b.k - 2.5));
  const order = [...spots.filter((s) => s.row < 5 && s !== eight), ...back];
  const balls = [{ id: 0, x: HEAD_SPOT.x, y: HEAD_SPOT.y, potted: false }, { id: EIGHT, x: eight.x, y: eight.y, potted: false }];
  ids.forEach((id, i) => balls.push({ id, x: order[i].x, y: order[i].y, potted: false }));
  return balls.sort((a, b) => a.id - b.id);
}

export const setLeft = (balls, set) => balls.filter((b) => !b.potted && set.includes(b.id)).length;

// The balls a seat may hit first: its set's, then the 8.
export function setTargets(balls, set) {
  const mine = balls.filter((b) => !b.potted && set.includes(b.id)).map((b) => b.id);
  return mine.length ? mine : [EIGHT];
}

// What a player may hit first in either game: for 8-ball their team's group (or an
// open table), for own sets their set.
export function legalFor(state, seat, balls = state.balls) {
  if (state.mode === 'sets') return setTargets(balls, state.sets[seat] ?? []);
  return targets(balls, state.groups[seat % 2]);
}

// What a shot means in own sets: { foul, why, win, lose (out), again, respot8 }.
export function judgeSetShot({ before, events, set, brk }) {
  const potted = events.pocketed.map((p) => p.id);
  const scratch = potted.includes(0);
  const eight = potted.includes(EIGHT);
  const objects = potted.filter((id) => id !== 0 && id !== EIGHT);
  const legal = setTargets(before, set);
  const onEight = legal.length === 1 && legal[0] === EIGHT;
  let why = null;
  if (scratch) why = 'scratch';
  else if (events.first == null) why = 'no ball hit';
  else if (!brk && !legal.includes(events.first)) why = events.first === EIGHT ? 'hit the 8 first' : 'hit someone else’s ball first';
  else if (!brk && !potted.length && !events.rail) why = 'no ball hit a cushion';
  const foul = !!why;
  if (eight && brk) return { foul, why, win: false, lose: false, again: !foul && objects.length > 0, respot8: true };
  if (eight) {
    const win = onEight && !foul;
    return { foul, why, win, lose: !win, again: false, respot8: !win };
  }
  const again = !foul && (brk ? objects.length > 0 : objects.some((id) => set.includes(id)));
  return { foul, why, win: false, lose: false, again, respot8: false };
}

// The next seat still in after `seat`.
export function nextIn(seat, out) {
  const n = out.length;
  for (let k = 1; k <= n; k++) {
    const s = (seat + k) % n;
    if (!out[s]) return s;
  }
  return seat;
}
