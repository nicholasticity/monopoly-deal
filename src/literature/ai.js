// Computer opponents for Literature. A bot never looks at another player's cards.
// It remembers every question: a miss means that player does not hold the card, a
// hit means the asker does. When a half-suit is known to sit entirely with its own
// team, card by card, it claims and names those seats. Until then it asks along
// one half-suit, preferring a card only one opponent could still hold.
import { HALVES, halfOf, teamOf, halfByKey } from './rules.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class LiteratureAI {
  constructor({ delay = 0, rng = Math.random } = {}) {
    this.delay = delay;
    this.rng = rng;
  }

  async chooseLiterature(game, me) {
    if (this.delay) await sleep(this.delay * (0.9 + this.rng() * 1.1));
    return decideLiterature(game.state, me, this.rng);
  }

  async chooseSeat(game, me, ids) {
    if (this.delay) await sleep(this.delay * (0.3 + this.rng() * 0.4));
    return decideSeat(game.state, ids, this.rng);
  }
}

// Where each remaining card could sit, from this player's own hand and the questions.
export function locate(state, me) {
  const loc = new Map();
  const claimed = new Set(state.books.map((b) => b.key));
  for (const half of HALVES) {
    if (claimed.has(half.key)) continue;
    for (const key of half.cards) loc.set(key, new Set(state.players.map((p) => p.id)));
  }
  for (const [key, set] of loc) {
    if (me.hand.some((c) => c.key === key)) {
      set.clear();
      set.add(me.id);
    } else set.delete(me.id);
  }
  for (const q of state.questions) {
    const set = loc.get(q.key);
    if (!set) continue;
    set.delete(q.asker);
    if (q.hit) {
      set.clear();
      set.add(q.asker);
    } else set.delete(q.target);
    if (!set.size) for (const p of state.players) if (p.hand.length && p.id !== me.id) set.add(p.id);
  }
  for (const p of state.players) {
    if (p.hand.length) continue;
    for (const set of loc.values()) set.delete(p.id);
  }
  for (const [key, set] of loc) {
    if (me.hand.some((c) => c.key === key)) {
      set.clear();
      set.add(me.id);
    } else set.delete(me.id);
    if (!set.size) for (const p of state.players) if (p.hand.length && p.id !== me.id) set.add(p.id);
  }
  return loc;
}

function claimed(state) {
  return new Set(state.books.map((b) => b.key));
}

function holdersFrom(loc, half, rng) {
  const holders = {};
  for (const key of half.cards) {
    const ids = [...loc.get(key)];
    holders[key] = ids.length === 1 ? ids[0] : ids[Math.floor(rng() * ids.length)];
  }
  return holders;
}

// A claim when every card of a half-suit is known to one teammate. `loose` also
// claims a half-suit the team owns even where two teammates could still hold a card.
function claimKnown(state, me, loc, rng, loose) {
  const mine = me.team;
  const out = [];
  for (const half of HALVES) {
    if (claimed(state).has(half.key)) continue;
    const sets = half.cards.map((key) => loc.get(key));
    if (sets.some((set) => !set?.size)) continue;
    const teamOwns = sets.every((set) => [...set].every((id) => teamOf(id) === mine));
    if (!teamOwns) continue;
    if (!loose && sets.some((set) => set.size !== 1)) continue;
    if (!me.hand.some((c) => halfOf(c) === half.key) && !sets.every((set) => set.size === 1)) continue;
    out.push({ half, exact: sets.every((set) => set.size === 1), held: me.hand.filter((c) => halfOf(c) === half.key).length });
  }
  out.sort((a, b) => b.exact - a.exact || b.held - a.held);
  if (!out.length) return null;
  return { type: 'claim', half: out[0].half.key, holders: holdersFrom(loc, out[0].half, rng) };
}

function guessClaim(state, me, loc, rng) {
  const open = HALVES.filter((h) => !claimed(state).has(h.key) && me.hand.some((c) => halfOf(c) === h.key));
  const pool = open.length ? open : HALVES.filter((h) => !claimed(state).has(h.key));
  if (!pool.length) return null;
  pool.sort((a, b) => me.hand.filter((c) => halfOf(c) === b.key).length - me.hand.filter((c) => halfOf(c) === a.key).length);
  const half = pool[0];
  const mates = state.players.filter((p) => p.team === me.team && (p.hand.length || p.id === me.id));
  const holders = {};
  for (const key of half.cards) {
    if (me.hand.some((c) => c.key === key)) holders[key] = me.id;
    else {
      const known = [...(loc.get(key) ?? [])].filter((id) => teamOf(id) === me.team);
      const ids = known.length ? known : mates.map((p) => p.id);
      holders[key] = ids[Math.floor(rng() * ids.length)];
    }
  }
  return { type: 'claim', half: half.key, holders };
}

export function decideLiterature(state, me, rng = Math.random) {
  const loc = locate(state, me);
  if (state.forced) {
    const half = halfByKey[state.forced];
    const mates = state.players.filter((p) => p.team === me.team && (p.hand.length || p.id === me.id));
    const holders = {};
    for (const key of half.cards) {
      const known = [...(loc.get(key) ?? [])].filter((id) => teamOf(id) === me.team);
      if (me.hand.some((c) => c.key === key)) holders[key] = me.id;
      else holders[key] = (known.length ? known : mates.map((p) => p.id))[Math.floor(rng() * Math.max(1, known.length || mates.length))];
    }
    return { type: 'claim', half: half.key, holders };
  }
  const exact = claimKnown(state, me, loc, rng, false);
  if (exact) return exact;
  const loose = state.questions.length > 36 ? claimKnown(state, me, loc, rng, true) : null;
  if (loose) return loose;
  if (state.questions.length > 72) {
    const guess = guessClaim(state, me, loc, rng);
    if (guess) return guess;
  }

  const opps = state.players.filter((p) => p.team !== me.team && p.hand.length);
  const asks = [];
  for (const half of HALVES) {
    if (claimed(state).has(half.key)) continue;
    const held = me.hand.filter((c) => halfOf(c) === half.key);
    if (!held.length) continue;
    for (const key of half.cards) {
      if (me.hand.some((c) => c.key === key)) continue;
      const who = [...(loc.get(key) ?? [])].filter((id) => opps.some((p) => p.id === id));
      if (!who.length) continue;
      asks.push({ half, key, suit: half.suit, rank: Number(key.slice(half.suit.length + 1)), who, held: held.length });
    }
  }
  if (!asks.length) return guessClaim(state, me, loc, rng) ?? { type: 'pass' };
  asks.sort((a, b) => a.who.length - b.who.length || b.held - a.held || rng() - 0.5);
  const pick = asks[0];
  return { type: 'ask', target: pick.who[Math.floor(rng() * pick.who.length)], suit: pick.suit, rank: pick.rank };
}

// The teammate or opponent, among `ids`, with the most cards.
export function decideSeat(state, ids, rng = Math.random) {
  const pool = ids.map((id) => state.players[id]).filter(Boolean);
  pool.sort((a, b) => b.hand.length - a.hand.length || rng() - 0.5);
  return pool[0]?.id ?? ids[0];
}
