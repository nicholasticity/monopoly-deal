// Pool table physics: balls sliding, then rolling to a stop, bouncing off each other
// and the cushions, and dropping into pockets. Deterministic: only + − × ÷ and
// Math.sqrt (no trig), which give the same results in every browser and on the server,
// so a shot replayed from the same positions and cue ball velocity ends the same
// everywhere.
//
// Each ball has a velocity v and a "roll" w: how fast its surface turns (its spin times
// its radius), so w = v is rolling naturally. A struck ball starts with w = 0, sliding;
// friction on the cloth works on the slip v − w until it rolls, at 5/7 of its speed.
// Balls trade only v when they meet, so a rolling cue ball that hits a ball full on
// stops, then its roll carries it on after it (follow); the ball it hit slides first.
// Units are metres and seconds; x runs along the table (head rail at 0, foot rail at
// LENGTH), y across it.
//
// Spin: the cue can strike above or below centre (top spin carries the cue ball on
// after a hit, back spin draws it back) and left or right of it (side spin, "english",
// which kicks it sideways off a cushion). Top and back spin start w ahead of or behind
// v; side spin is s, the surface speed of its spin about the vertical: it wears off on
// the cloth and the cushion grips it.

export const LENGTH = 1.98; // a 7-foot (bar) table's playing surface: the balls look
export const WIDTH = 0.99; // bigger on a phone than on a 9-foot one
export const R = 0.028575; // ball radius (2¼" balls)

// Pockets: the four corners and the middle of each long rail. A ball whose centre
// comes within `r` of a pocket drops.
export const POCKETS = [
  { x: 0, y: 0, r: 0.06 },
  { x: LENGTH / 2, y: -0.02, r: 0.045 },
  { x: LENGTH, y: 0, r: 0.06 },
  { x: 0, y: WIDTH, r: 0.06 },
  { x: LENGTH / 2, y: WIDTH + 0.02, r: 0.045 },
  { x: LENGTH, y: WIDTH, r: 0.06 },
];
// The pockets' jaws: the cushion stops a little way from each pocket, and its end (the
// nose, rounded, NOSE across) is what a ball rattles off when it doesn't go in clean.
// CORNER_JAW: how far along each rail from a corner the cushion ends; SIDE_JAW: either
// side of a middle pocket. Between the jaws there's no cushion: the pocket's mouth.
export const CORNER_JAW = 0.08;
export const SIDE_JAW = 0.065;
export const NOSE = 0.006;
export const JAWS = [
  ...[[0, 0], [LENGTH, 0], [0, WIDTH], [LENGTH, WIDTH]].flatMap(([cx, cy]) => {
    const sx = cx ? -1 : 1;
    const sy = cy ? -1 : 1;
    // On the end rail and on the long rail, just outside the cushion's line.
    return [{ x: cx + sx * CORNER_JAW, y: cy - sy * NOSE }, { x: cx - sx * NOSE, y: cy + sy * CORNER_JAW }];
  }),
  ...[0, WIDTH].flatMap((cy) => [-1, 1].map((k) => ({ x: LENGTH / 2 + k * SIDE_JAW, y: cy ? cy + NOSE : -NOSE }))),
];
// Whether the cushion along a long rail (x) or an end rail (y) is there, or that's a
// pocket's mouth.
const longCushion = (x) => x > CORNER_JAW && x < LENGTH - CORNER_JAW && (x < LENGTH / 2 - SIDE_JAW || x > LENGTH / 2 + SIDE_JAW);
const endCushion = (y) => y > CORNER_JAW && y < WIDTH - CORNER_JAW;

// How long the cue takes to swing round, draw back and strike before a shot plays out
// (ms): the view draws it, and the engine waits for it.
export const STROKE_MS = 650;

// The fastest cue ball (a full-power break), in m/s.
export const MAX_SPEED = 7;
export const DT = 1 / 500; // seconds per step
// Sliding friction on the cloth (m/s²: 0.2 g), and what rolling loses (m/s², and a
// little more in proportion to speed, 1/s).
const SLIDE = 1.96;
export const ROLL = 0.3;
export const DAMP = 0.1;
const BALL_E = 0.94; // ball-on-ball restitution
const RAIL_E = 0.74; // cushion restitution
// A cushion takes most of a ball's roll into it, and some of its roll along it.
const RAIL_ROLL_IN = 0.35;
const RAIL_ROLL_ALONG = 0.85;
// Side spin: how fast the cloth wears it off (surface speed, m/s²), and how hard a
// cushion grips it (friction against the cushion's push).
const SPIN_FRIC = 1.2;
const RAIL_GRIP = 0.2;
// The cue tip may strike up to half the ball's radius off centre; that sets the ball
// turning at 5/2 · 0.5 of its speed (a solid ball struck off centre).
const SPIN_K = 1.25;
const STOP = 0.005; // slower than this (m/s), and not slipping, is stopped
const MAX_TIME = 40; // no shot lasts longer (s)

// `balls`: [{ id, x, y, potted }], id 0 the cue ball. The cue ball leaves along
// (dx, dy) (normalised here) at `power` (0–1) of MAX_SPEED, struck at `spin` { x, y }
// off centre (each −1 to 1, within the unit circle: x > 0 right of centre as the
// shooter sees it, y > 0 above).
// Returns { balls (where they end up), time, events, frames? }:
//   events.first: the first ball the cue ball touched (id, or null), events.firstT when
//   (s)
//   events.pocketed: [{ id, pocket }] in the order they dropped
//   events.rail: whether any ball touched a cushion after the cue ball's first contact
//   events.cushions: [{ t, speed }] balls meeting a cushion, for sounds
//   events.hits: [{ t, speed }] ball-on-ball knocks and events.drops: [{ t, id, speed }], for sounds
// With record: n, `frames` holds every ball's position every n steps:
// [[x0, y0, x1, y1, …] per ball id, NaN while potted].
// maxTime: stop sooner (for the aiming guide).
export function simulate(balls, dx, dy, power, { record = 0, spin = null, maxTime = MAX_TIME } = {}) {
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  const speed = Math.max(0, Math.min(1, power)) * MAX_SPEED;
  const live = balls.map((b) => ({ id: b.id, x: b.x, y: b.y, vx: 0, vy: 0, wx: 0, wy: 0, s: 0, potted: !!b.potted }));
  const cue = live.find((b) => b.id === 0);
  const ux = dx / len;
  const uy = dy / len;
  cue.vx = ux * speed;
  cue.vy = uy * speed;
  const { x: side, y: top } = spinOf(spin);
  cue.wx = ux * speed * SPIN_K * top;
  cue.wy = uy * speed * SPIN_K * top;
  // Struck right of centre, it turns anticlockwise seen from above: its front moves left.
  cue.s = -speed * SPIN_K * side;
  const events = { first: null, firstT: null, pocketed: [], rail: false, cushions: [], hits: [], drops: [] };
  const frames = record ? [] : null;
  const snap = () => {
    const row = [];
    for (const b of live) {
      row[2 * b.id] = b.potted ? NaN : b.x;
      row[2 * b.id + 1] = b.potted ? NaN : b.y;
    }
    frames.push(row);
  };
  if (record) snap();
  let t = 0;
  let step = 0;
  for (; t < maxTime; t += DT, step++) {
    let moving = false;
    for (const b of live) {
      if (b.potted || (b.vx === 0 && b.vy === 0 && b.wx === 0 && b.wy === 0)) continue;
      if (b.s !== 0) {
        const ds = SPIN_FRIC * DT;
        b.s = b.s > ds ? b.s - ds : b.s < -ds ? b.s + ds : 0;
      }
      const sx = b.vx - b.wx;
      const sy = b.vy - b.wy;
      const slip = Math.sqrt(sx * sx + sy * sy);
      if (slip > 1e-4) {
        // Sliding: friction against the slip slows the ball and turns its roll (the
        // roll gains 5/2 as much, for a solid ball), until they match.
        const dv = SLIDE * DT;
        if (slip <= 3.5 * dv) {
          // This step it starts rolling: at the speed that keeps its momentum about the
          // point touching the cloth.
          b.vx = b.wx = (5 * b.vx + 2 * b.wx) / 7;
          b.vy = b.wy = (5 * b.vy + 2 * b.wy) / 7;
        } else {
          const ux = sx / slip;
          const uy = sy / slip;
          b.vx -= dv * ux;
          b.vy -= dv * uy;
          b.wx += 2.5 * dv * ux;
          b.wy += 2.5 * dv * uy;
        }
      } else {
        // Rolling: it slows gently, and stops once slow enough.
        const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        const slower = v - (ROLL + DAMP * v) * DT;
        if (slower <= STOP) {
          b.vx = b.vy = b.wx = b.wy = b.s = 0;
          continue;
        }
        b.vx *= slower / v;
        b.vy *= slower / v;
        b.wx = b.vx;
        b.wy = b.vy;
      }
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      moving = true;
    }
    if (!moving) break;
    // Pockets first, so a ball heading into one drops rather than bouncing off its jaws.
    // A ball that got right past a mouth's line (into the wood) has gone in too.
    for (const b of live) {
      if (b.potted) continue;
      const out = b.x < -R / 2 || b.x > LENGTH + R / 2 || b.y < -R / 2 || b.y > WIDTH + R / 2;
      let nearest = 0;
      let nearD = Infinity;
      for (let p = 0; p < POCKETS.length; p++) {
        const q = POCKETS[p];
        const ex = b.x - q.x;
        const ey = b.y - q.y;
        const d2 = ex * ex + ey * ey;
        if (d2 < nearD) [nearest, nearD] = [p, d2];
      }
      for (let p = 0; p < POCKETS.length; p++) {
        const q = POCKETS[p];
        const ex = b.x - q.x;
        const ey = b.y - q.y;
        if (ex * ex + ey * ey < q.r * q.r || (out && p === nearest)) {
          const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
          b.potted = true;
          b.vx = b.vy = b.wx = b.wy = b.s = 0;
          events.pocketed.push({ id: b.id, pocket: p });
          events.drops.push({ t, id: b.id, speed });
          break;
        }
      }
    }
    // Ball on ball: equal masses, so they swap the part of their velocity along the
    // line between their centres (less a little lost). Their roll stays with them.
    for (let i = 0; i < live.length; i++) {
      const a = live[i];
      if (a.potted) continue;
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j];
        if (b.potted) continue;
        const nx = b.x - a.x;
        const ny = b.y - a.y;
        const d2 = nx * nx + ny * ny;
        if (d2 >= 4 * R * R) continue;
        const d = Math.sqrt(d2) || 1e-9;
        const ux = nx / d;
        const uy = ny / d;
        const closing = (a.vx - b.vx) * ux + (a.vy - b.vy) * uy;
        if (closing > 0) {
          const j2 = ((1 + BALL_E) / 2) * closing;
          a.vx -= j2 * ux;
          a.vy -= j2 * uy;
          b.vx += j2 * ux;
          b.vy += j2 * uy;
          if (events.first == null && (a.id === 0 || b.id === 0)) {
            events.first = a.id === 0 ? b.id : a.id;
            events.firstT = t;
          }
          events.hits.push({ t, speed: closing });
        }
        // Never left overlapping.
        const push = (2 * R - d) / 2;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    }
    // Cushions.
    for (const b of live) {
      if (b.potted) continue;
      let bounced = false;
      let into = 0;
      // Side spin against a cushion: the cushion grips the turning ball where it touches
      // and kicks it along the cushion (as far as its push allows, and until the ball's
      // surface there stops slipping), which uses up some of the spin. (nx, ny): out of
      // the table, into the cushion.
      const english = (nx, ny, vin) => {
        if (b.s === 0) return;
        const kick = Math.min(RAIL_GRIP * (1 + RAIL_E) * vin, (2 / 7) * (b.s > 0 ? b.s : -b.s));
        const sign = b.s > 0 ? 1 : -1;
        // Its surface there moves s along (−ny, nx); the kick is the other way.
        b.vx += sign * kick * ny;
        b.vy -= sign * kick * nx;
        b.s -= sign * 2.5 * kick;
      };
      // Off a cushion: back out across it, losing some speed; most of the roll into the
      // cushion goes, so the ball slides away and picks up its roll again.
      const offX = (nx) => {
        const vin = b.vx > 0 ? b.vx : -b.vx;
        b.vx = -b.vx * RAIL_E;
        b.wx = -b.wx * RAIL_ROLL_IN;
        b.wy *= RAIL_ROLL_ALONG;
        english(nx, 0, vin);
        bounced = true;
        into = vin > into ? vin : into;
      };
      const offY = (ny) => {
        const vin = b.vy > 0 ? b.vy : -b.vy;
        b.vy = -b.vy * RAIL_E;
        b.wy = -b.wy * RAIL_ROLL_IN;
        b.wx *= RAIL_ROLL_ALONG;
        english(0, ny, vin);
        bounced = true;
        into = vin > into ? vin : into;
      };
      if (endCushion(b.y)) {
        if (b.x < R) { b.x = R; if (b.vx < 0) offX(-1); }
        else if (b.x > LENGTH - R) { b.x = LENGTH - R; if (b.vx > 0) offX(1); }
      }
      if (longCushion(b.x)) {
        if (b.y < R) { b.y = R; if (b.vy < 0) offY(-1); }
        else if (b.y > WIDTH - R) { b.y = WIDTH - R; if (b.vy > 0) offY(1); }
      }
      // The jaws' noses, near the mouths: off one like off a cushion, along the line
      // from the nose to the ball.
      if (b.x < CORNER_JAW + R + NOSE || b.x > LENGTH - CORNER_JAW - R - NOSE || b.y < CORNER_JAW + R + NOSE || b.y > WIDTH - CORNER_JAW - R - NOSE || (b.x > LENGTH / 2 - SIDE_JAW - R - NOSE && b.x < LENGTH / 2 + SIDE_JAW + R + NOSE)) {
        for (const j of JAWS) {
          const ex = b.x - j.x;
          const ey = b.y - j.y;
          const d2 = ex * ex + ey * ey;
          const reach = R + NOSE;
          if (d2 >= reach * reach) continue;
          const d = Math.sqrt(d2) || 1e-9;
          const nx = ex / d;
          const ny = ey / d;
          b.x = j.x + nx * reach;
          b.y = j.y + ny * reach;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            b.vx -= (1 + RAIL_E) * vn * nx;
            b.vy -= (1 + RAIL_E) * vn * ny;
            const wn = b.wx * nx + b.wy * ny;
            if (wn < 0) {
              b.wx -= (1 + RAIL_ROLL_IN) * wn * nx;
              b.wy -= (1 + RAIL_ROLL_IN) * wn * ny;
            }
            bounced = true;
            into = -vn > into ? -vn : into;
          }
        }
      }
      if (bounced && events.first != null) events.rail = true;
      if (bounced) events.cushions.push({ t, speed: into });
    }
    if (record && step % record === 0) snap();
  }
  if (record) snap();
  return {
    balls: live.map((b) => ({ id: b.id, x: b.x, y: b.y, potted: b.potted })),
    time: t,
    events,
    frames,
    frameDt: record * DT,
  };
}

// A cue tip's place on the ball, made safe: numbers, inside the unit circle.
export function spinOf(spin) {
  let x = Number.isFinite(spin?.x) ? spin.x : 0;
  let y = Number.isFinite(spin?.y) ? spin.y : 0;
  const d = Math.sqrt(x * x + y * y);
  if (d > 1) {
    x /= d;
    y /= d;
  }
  return { x, y };
}

// Whether a ball at (x, y) would sit on the table without touching another.
export function fits(balls, x, y, ignore = 0) {
  if (!(x >= R && x <= LENGTH - R && y >= R && y <= WIDTH - R)) return false;
  const near = (ax, ay, d) => (ax - x) * (ax - x) + (ay - y) * (ay - y) < d * d;
  if (POCKETS.some((p) => near(p.x, p.y, p.r + R))) return false;
  return balls.every((b) => b.potted || b.id === ignore || !near(b.x, b.y, 2 * R));
}
