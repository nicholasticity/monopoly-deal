// Computer opponents for Bluff. A bot lays every card it really has of the rank
// now due (so a truthful hand gets smaller), and otherwise one card it can spare.
// It calls bluff when the play cannot be true, and only sometimes otherwise, so a
// truthful last card is usually let through.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class BluffAI {
  constructor({ delay = 0, rng = Math.random } = {}) {
    this.delay = delay;
    this.rng = rng;
  }

  async layCards(game, me) {
    if (this.delay) await sleep(this.delay * (0.8 + this.rng() * 0.8));
    return { cards: decideLay(me.hand, game.state.rank, this.rng) };
  }

  async callBluff(game, me) {
    if (this.delay) await sleep(this.delay * (0.35 + this.rng() * 0.5));
    const last = game.state.lastPlay;
    return decideCall(me.hand, last.cards.length, last.rank, this.rng);
  }
}

// Card ids to lay for `rank`. Every real one, up to four; otherwise a single discard.
export function decideLay(hand, rank, rng = Math.random) {
  const real = hand.filter((c) => c.rank === rank);
  if (real.length) return real.slice(0, 4).map((c) => c.id);
  const groups = new Map();
  for (const c of hand) groups.set(c.rank, [...(groups.get(c.rank) ?? []), c]);
  const singles = [...groups.values()].filter((g) => g.length === 1);
  const pool = singles.length ? singles : [...groups.values()];
  const group = pool[Math.floor(rng() * pool.length)];
  return [group[0].id];
}

// Whether to call, given how many of that rank are already in this hand.
export function decideCall(hand, played, rank, rng = Math.random) {
  const mine = hand.filter((c) => c.rank === rank).length;
  if (mine + played > 4) return true;
  let p = 0.08;
  if (played === 2) p = mine >= 2 ? 0.72 : mine === 1 ? 0.38 : 0.12;
  else if (played === 3) p = mine >= 1 ? 0.78 : 0.2;
  else if (played >= 4) p = mine >= 1 ? 1 : 0.28;
  return rng() < p;
}
