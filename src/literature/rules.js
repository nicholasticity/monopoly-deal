// Literature (also called Fish): two teams collect half-suits by asking the other
// team for one card at a time, then claiming a half-suit by saying who holds each
// card. Eights are out of the deck. Low is 2–7, high is 9–ace, six cards each.
import { buildDeck as standardDeck, SUITS, SUIT_ORDER, shortName } from '../callbridge/cards.js';

export const LOW_RANKS = [2, 3, 4, 5, 6, 7];
export const HIGH_RANKS = [9, 10, 11, 12, 13, 14];
export const TEAM_NAMES = ['Gold', 'Blue'];
// Six is the usual table; eight plays four against four.
export const TABLE_SIZES = [6, 8];

export const bandOf = (rank) => (LOW_RANKS.includes(rank) ? 'low' : HIGH_RANKS.includes(rank) ? 'high' : null);
export const halfKey = (suit, rank) => {
  const band = bandOf(rank);
  return band ? `${suit}-${band}` : null;
};
export const halfOf = (card) => halfKey(card.suit, card.rank);
export const teamOf = (id) => id % 2;

export const HALVES = SUIT_ORDER.flatMap((suit) => ['low', 'high'].map((band) => {
  const ranks = band === 'low' ? LOW_RANKS : HIGH_RANKS;
  return { key: `${suit}-${band}`, suit, band, ranks, cards: ranks.map((rank) => `${suit}-${rank}`) };
}));
export const halfByKey = Object.fromEntries(HALVES.map((h) => [h.key, h]));

export function buildDeck() {
  return standardDeck().filter((c) => c.rank !== 8).map((c, i) => ({ ...c, id: i + 1 }));
}

// Six players take 8 cards, eight players take 6. Anything else is not a table.
export function tableSize(n) {
  return TABLE_SIZES.includes(n) ? n : null;
}

export function sortHand(hand) {
  return hand.sort((a, b) => SUIT_ORDER.indexOf(a.suit) - SUIT_ORDER.indexOf(b.suit) || a.rank - b.rank);
}

// A legal question: a card you do not hold, in a half-suit where you hold a different card, asked of an opponent who still has cards.
export function validAsk(hand, targetHand, card, sameTeam) {
  if (sameTeam || !card || !targetHand?.length) return false;
  if (hand.some((c) => c.key === card.key)) return false;
  const half = halfOf(card);
  if (!half) return false;
  return hand.some((c) => halfOf(c) === half);
}

// Questions this hand can ask of these opponents (player objects with id, team, hand).
export function legalAsks(me, players) {
  const out = [];
  for (const half of HALVES) {
    const held = me.hand.filter((c) => halfOf(c) === half.key);
    if (held.length < 1) continue;
    const mine = new Set(me.hand.map((c) => c.key));
    for (const key of half.cards) {
      if (mine.has(key)) continue;
      const card = { key, suit: half.suit, rank: Number(key.slice(half.suit.length + 1)) };
      for (const p of players) {
        if (p.id === me.id || p.team === me.team || !p.hand.length) continue;
        if (validAsk(me.hand, p.hand, card, false)) out.push({ target: p.id, suit: half.suit, rank: card.rank, key });
      }
    }
  }
  return out;
}

// How a claim of `half` comes out. `holders` maps every card key of the half to the
// teammate said to hold it. `players` carry the real hands.
// - an opponent holds any card of it: the other team scores it
// - the team has all six, and every seat is right: the team scores it
// - the team has all six, but a seat is wrong: the half-suit is set aside
export function judgeClaim(half, holders, players, team) {
  const spec = halfByKey[half];
  if (!spec) return null;
  const located = new Map();
  for (const p of players) for (const c of p.hand) if (halfOf(c) === half) located.set(c.key, p.id);
  if (located.size !== spec.cards.length) return null;
  const mates = new Set(players.filter((p) => p.team === team).map((p) => p.id));
  if ([...located.values()].some((id) => !mates.has(id))) return { result: 'opponents', located };
  const right = spec.cards.every((key) => holders?.[key] === located.get(key));
  return { result: right ? 'team' : 'cancelled', located };
}

export const cardName = (card) => shortName(card);

// "low Hearts", "high Spades": restyle() turns the suit name into the deck on screen.
export const halfName = (half) => {
  const spec = typeof half === 'string' ? halfByKey[half] : half;
  return `${spec.band} ${SUITS[spec.suit].name}`;
};
