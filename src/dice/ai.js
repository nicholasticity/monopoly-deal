// Computer players for Liar's dice. A bot knows its own dice and nothing else, and
// reckons the odds of the rest: each hidden die shows a given face one time in six
// (one in three with wild ones). It calls the last bid a lie when that bid is less
// likely to be true than its own best bid, and otherwise makes the raise it likes
// best, leaning on faces it holds. Now and then it bluffs a little.
import { bidFaces, countFace, minQty, isRaise } from './rules.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The chance that at least k of n dice come up, each with chance p.
export function atLeast(k, n, p) {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let term = (1 - p) ** n;
  let below = 0;
  for (let i = 0; i < k; i++) {
    below += term;
    term *= ((n - i) / (i + 1)) * (p / (1 - p));
  }
  return Math.max(0, Math.min(1, 1 - below));
}

// How likely `bid` is true, seen from `mine` with `hidden` dice unseen.
export function chanceTrue(bid, mine, hidden, wild) {
  const p = wild && bid.face !== 1 ? 1 / 3 : 1 / 6;
  return atLeast(bid.qty - countFace(mine, bid.face, wild), hidden, p);
}

// How unlikely the last bid must look before a bot calls it (it's noisy, so bots
// differ a little from call to call).
export const CALL_BELOW = 0.2;

// The bot's move: { bid: { qty, face } } or { liar: true }.
export function decideMove({ mine, total, prev, wild, rng = Math.random, callBelow = CALL_BELOW }) {
  const hidden = total - mine.length;
  const opts = { wild, total };
  // Every face at its lowest raise, and one more besides, scored by how likely it is,
  // with a nudge for the faces this bot holds (it would rather bid what it can see).
  let best = null;
  for (const face of bidFaces(wild)) {
    const lo = minQty(face, prev);
    for (const qty of [lo, lo + 1]) {
      const bid = { qty, face };
      if (!isRaise(bid, prev, opts)) continue;
      const p = chanceTrue(bid, mine, hidden, wild);
      // The higher of the two only when it's nearly as safe: it pushes the next player.
      const score = p - (qty > lo ? 0.08 : 0) + 0.03 * countFace(mine, face, wild) + rng() * 0.1;
      if (!best || score > best.score) best = { bid, score, p };
    }
  }
  if (!prev) return { bid: openingBid(mine, total, wild, rng) };
  if (!best) return { liar: true };
  const lastTrue = chanceTrue(prev, mine, hidden, wild);
  if (lastTrue >= 0.999) return { bid: best.bid };
  if (lastTrue <= 0.001) return { liar: true };
  // Call a bid that looks unlikely, unless our own best raise looks even worse.
  const call = lastTrue < callBelow + (rng() - 0.5) * 0.1 || 1 - lastTrue > best.p + 0.25;
  return call ? { liar: true } : { bid: best.bid };
}

// The round's first bid: a safe count of the face it holds most of, less a little, so
// there's room to bid round the table, as a person would open.
export function openingBid(mine, total, wild, rng = Math.random) {
  const hidden = total - mine.length;
  let best = null;
  for (const face of bidFaces(wild)) {
    let qty = 1;
    while (qty < total && chanceTrue({ qty: qty + 1, face }, mine, hidden, wild) >= 0.85) qty++;
    const score = qty + countFace(mine, face, wild) * 0.3 + rng() * 0.5;
    if (!best || score > best.score) best = { bid: { qty, face }, score };
  }
  const bid = best.bid;
  bid.qty = Math.max(1, bid.qty - Math.floor(rng() * 3));
  return bid;
}

export class DiceAI {
  constructor({ delay = 0, rng = Math.random } = {}) {
    this.delay = delay;
    this.rng = rng;
  }

  async chooseDiceBid(game, me) {
    if (this.delay) await sleep(this.delay * (1 + this.rng() * 1.2));
    const { state } = game;
    return decideMove({ mine: me.dice, total: state.total, prev: state.bid, wild: state.wild, rng: this.rng });
  }
}
