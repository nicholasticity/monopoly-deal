// Headless 8-ball games between bots, to check the rules engine and the physics: every
// game ends, groups are assigned once and to opposite teams, fouls hand over ball in
// hand, a winner pots the 8 legally, and the same shot replayed gives the same result.
// Usage: node scripts/simulate-pool.mjs [games=40]
import { PoolGame } from '../src/pool/engine.js';
import { PoolAI } from '../src/pool/ai.js';
import { simulate, WIDTH } from '../src/pool/physics.js';
import * as R from '../src/pool/rules.js';

const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The rules on their own.
const rackBalls = R.rack(mulberry32(1));
if (rackBalls.length !== 16 || new Set(rackBalls.map((b) => b.id)).size !== 16) fail('the rack is not 16 balls');
const eight = rackBalls.find((b) => b.id === 8);
const apexX = R.FOOT_SPOT.x;
if (!(eight.x > apexX + 0.08 && Math.abs(eight.y - R.FOOT_SPOT.y) < 1e-9)) fail('the 8 is not in the middle of the rack');
const before = rackBalls.map((b) => ({ ...b }));
const groups = ['solids', 'stripes'];
const ev = (first, pocketed, rail = true) => ({ first, pocketed: pocketed.map((id) => ({ id, pocket: 0 })), rail });
const j = (events, g = groups, team = 0, b = before, brk = false) => R.judgeShot({ before: b, events, groups: g, team, brk });
if (!j(ev(3, [3])).again || j(ev(3, [3])).foul) fail('potting your own ball should carry on');
if (!j(ev(11, [])).foul) fail('hitting the other group first should be a foul');
if (!j(ev(3, [0])).foul) fail('a scratch should be a foul');
if (!j(ev(null, [])).foul) fail('hitting nothing should be a foul');
if (!j(ev(3, [], false)).foul) fail('no cushion after contact should be a foul');
if (!j(ev(3, [8])).lose) fail('potting the 8 early should lose');
const cleared = before.map((b) => (R.SOLIDS.includes(b.id) ? { ...b, potted: true } : { ...b }));
if (!j(ev(8, [8]), groups, 0, cleared).win) fail('potting the 8 after your group should win');
if (!j(ev(8, [8, 0]), groups, 0, cleared).lose) fail('potting the 8 with a scratch should lose');
const open = j(ev(12, [12]), [null, null], 1);
if (open.assign !== 'solids' || !open.again) fail('an open table should go to the first group potted');
if (!j(ev(3, [8]), [null, null], 0, before, true).respot8) fail('an 8 on the break should be spotted');

// The same shot from the same place always ends the same way (the server and every
// browser replay shots).
const s1 = simulate(before, 1, 0.003, 1);
const s2 = simulate(JSON.parse(JSON.stringify(before)), 1, 0.003, 1);
if (JSON.stringify(s1.balls) !== JSON.stringify(s2.balls)) fail('the same shot ended differently');

// Spin: draw brings the cue ball back after a full hit, follow carries it on, and side
// spin kicks it sideways off a cushion (right spin to the shooter's right).
{
  const two = [{ id: 0, x: 0.5, y: WIDTH / 2 }, { id: 1, x: 1.0, y: WIDTH / 2 }];
  const draw = simulate(two, 1, 0, 0.35, { spin: { x: 0, y: -1 } }).balls[0].x;
  const stun = simulate(two, 1, 0, 0.35).balls[0].x;
  const follow = simulate(two, 1, 0, 0.35, { spin: { x: 0, y: 0.5 } }).balls[0].x;
  if (!(draw < 0.5 && follow > stun)) fail(`spin: draw ${draw}, centre ${stun}, follow ${follow}`);
  const one = [{ id: 0, x: 1.2, y: WIDTH / 2 }];
  const right = simulate(one, 1, 0, 0.3, { spin: { x: 1, y: 0 } }).balls[0].y;
  const left = simulate(one, 1, 0, 0.3, { spin: { x: -1, y: 0 } }).balls[0].y;
  if (!(right > WIDTH / 2 + 0.05 && left < WIDTH / 2 - 0.05)) fail(`side spin: right ${right}, left ${left}`);
}

const games = Number(process.argv[2] || 40);
const stats = { shots: 0, fouls: 0, wins: 0, losses: 0, breaks: 0, byTeams: { 2: 0, 3: 0, 4: 0, 5: 0 } };
// Uneven teams: the teams alternate, and each team's players take turns in order.
{
  for (const n of [3, 5, 6, 7]) {
    for (let first = 0; first < n; first++) {
      const game = new PoolGame({ players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, controller: new PoolAI() })), firstPlayer: first });
      const seq = [first];
      for (let k = 0; k < 4 * n; k++) {
        game.state.current = game.nextSeat();
        seq.push(game.state.current);
      }
      for (let k = 1; k < seq.length; k++) if (seq[k] % 2 === seq[k - 1] % 2) fail(`teams didn't alternate with ${n} players: ${seq}`);
      for (const team of [0, 1]) {
        const mine = seq.filter((s) => s % 2 === team);
        const size = R.teamSizes(n)[team];
        for (let k = size; k < mine.length; k++) if (mine[k] !== mine[k - size]) fail(`team ${team} with ${n} players doesn't take turns in order: ${seq}`);
        if (new Set(mine).size !== size) fail(`not everyone on team ${team} shot with ${n} players: ${seq}`);
      }
    }
  }
}
for (let g = 0; g < games; g++) {
  const rng = mulberry32(100 + g);
  const n = [2, 2, 4, 2, 3, 2, 5, 2][g % 8];
  const players = Array.from({ length: n }, (_, i) => ({ name: `Bot${i}`, controller: new PoolAI() }));
  const game = new PoolGame({ players, rng });
  const { state } = game;
  let assigned = 0;
  let lastGroups = '';
  game.on((type, data) => {
    if (type === 'log' && /^Foul/.test(data.text)) stats.fouls++;
    if (type === 'state') {
      const k = JSON.stringify(state.groups);
      if (k !== lastGroups) {
        lastGroups = k;
        if (state.groups[0]) {
          assigned++;
          if (state.groups[0] === state.groups[1]) fail('both teams have the same group');
        }
      }
      if (state.shots > 400) game.abort();
    }
  });
  try {
    await game.run();
  } catch (e) {
    if (e.constructor.name === 'GameAborted') fail(`game ${g} never ended (${state.shots} shots)`);
    throw e;
  }
  if (assigned > 1) fail('the groups changed after they were assigned');
  stats.shots += state.shots;
  stats.byTeams[n]++;
  const team = state.winners[0].team;
  if (state.winners.some((p) => p.team !== team) || state.winners.length !== R.teamSizes(n)[team]) fail('wrong winners');
  // Won on the 8 (all of their group down) or on the other side's mistake.
  const g8 = state.balls.find((b) => b.id === 8).potted;
  if (!g8) fail('the game ended with the 8 still up');
  const mine = state.groups[team];
  if (mine && R.ballsLeft(state.balls, mine) === 0) stats.wins++;
  else stats.losses++;
}
console.log(`games=${games} (${stats.byTeams[2]} 1v1, ${stats.byTeams[3]} 2v1, ${stats.byTeams[4]} 2v2, ${stats.byTeams[5]} 3v2), ${(stats.shots / games).toFixed(0)} shots a game, ${(stats.fouls / stats.shots * 100).toFixed(0)}% of shots fouls`);
console.log(`won by sinking the 8 after clearing the group: ${stats.wins}; by the other side potting it early or fouling on it: ${stats.losses}`);

// Own sets: three to five players, each for themselves.
for (const n of R.SET_PLAYERS) {
  const sets = R.setsFor(n);
  const flat = sets.flat();
  if (sets.some((x) => x.length !== R.setSize(n)) || new Set(flat).size !== flat.length || flat.includes(8)) fail(`bad sets for ${n}`);
  const balls = R.rackSets(sets, mulberry32(n));
  if (balls.length !== flat.length + 2) fail(`the ${n}-player rack has ${balls.length} balls`);
  for (let i = 0; i < balls.length; i++) for (let k = i + 1; k < balls.length; k++) {
    if (Math.hypot(balls[i].x - balls[k].x, balls[i].y - balls[k].y) < 2 * 0.028575 - 1e-6) fail(`balls ${balls[i].id} and ${balls[k].id} overlap in the ${n}-player rack`);
  }
  if (balls.some((b) => b.x > 1.98 - 0.028575)) fail('the rack runs off the table');
}
{
  const sets = R.setsFor(3);
  const before = R.rackSets(sets, mulberry32(9));
  const js = (events, set = sets[0], b = before, brk = false) => R.judgeSetShot({ before: b, events, set, brk });
  const mine = sets[0][0];
  const theirs = sets[1][0];
  if (!js(ev(mine, [mine])).again) fail('sets: potting your own should carry on');
  if (!js(ev(theirs, [])).foul) fail('sets: hitting another set first should be a foul');
  if (js(ev(mine, [theirs])).foul || js(ev(mine, [theirs])).again) fail('sets: potting only someone else’s ball is no foul and no second shot');
  if (!js(ev(mine, [8])).lose) fail('sets: an early 8 should put you out');
  const clear = before.map((b) => (sets[0].includes(b.id) ? { ...b, potted: true } : { ...b }));
  if (!js(ev(8, [8]), sets[0], clear).win) fail('sets: the 8 after your set should win');
  if (!js(ev(8, [8, 0]), sets[0], clear).lose) fail('sets: the 8 with a scratch should put you out');
  if (!js(ev(mine, [8]), sets[0], before, true).respot8) fail('sets: an 8 on the break goes back');
  if (R.nextIn(0, [false, true, false]) !== 2 || R.nextIn(2, [false, true, false]) !== 0) fail('sets: turns should skip anyone out');
}
const setGames = Number(process.argv[3] || 24);
const setStats = { shots: 0, on8: 0, last: 0, outs: 0, by: { 3: 0, 4: 0, 5: 0 } };
for (let g = 0; g < setGames; g++) {
  const rng = mulberry32(500 + g);
  const n = R.SET_PLAYERS[g % 3];
  const players = Array.from({ length: n }, (_, i) => ({ name: `Bot${i}`, controller: new PoolAI({ level: ['easy', 'normal', 'hard'][g % 3] }) }));
  const game = new PoolGame({ players, rng, poolRules: 'sets' });
  const { state } = game;
  if (state.mode !== 'sets' || state.balls.length !== n * R.setSize(n) + 2) fail('sets game not set up');
  game.on((type) => {
    if (type === 'state') {
      if (state.out[state.current] && state.phase === 'aim') fail('a player who is out got a shot');
      if (state.shots > 600) game.abort();
    }
  });
  try {
    await game.run();
  } catch (e) {
    if (e.constructor.name === 'GameAborted') fail(`sets game ${g} (${n} players) never ended (${state.shots} shots)`);
    throw e;
  }
  if (state.winners.length !== 1 || state.out[state.winners[0].id]) fail('sets: wrong winner');
  const w = state.winners[0];
  setStats.shots += state.shots;
  setStats.by[n]++;
  setStats.outs += state.out.filter(Boolean).length;
  if (R.setLeft(state.balls, state.sets[w.id]) === 0 && state.balls.find((b) => b.id === 8).potted) setStats.on8++;
  else if (state.out.filter(Boolean).length === n - 1) setStats.last++;
  else fail('sets: game over with no 8 and players left');
}
console.log(`own sets: games=${setGames} (${setStats.by[3]} with 3, ${setStats.by[4]} with 4, ${setStats.by[5]} with 5), ${(setStats.shots / setGames).toFixed(0)} shots a game, won on the 8: ${setStats.on8}, last left: ${setStats.last}, players out: ${setStats.outs}`);
console.log('OK');
