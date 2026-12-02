// Bluff (also called Cheat): the whole deck is dealt, and play goes round a fixed
// rank order. On your turn you lay 1–4 cards face down and call them the rank now
// due. Anyone else may call bluff. A lie means you pick up the pile; a truthful
// play means the caller does. The first player with no cards left wins.
import { buildDeck as standardDeck, SUITS, SUIT_ORDER, rankLabel } from '../callbridge/cards.js';

// Ace first, then 2 through king, then ace again.
export const SEQUENCE = [14, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
export const MIN_PLAY = 1;
export const MAX_PLAY = 4;

export const nextRank = (rank) => SEQUENCE[(SEQUENCE.indexOf(rank) + 1) % SEQUENCE.length];

const RANK_WORD = { 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };
export const rankWord = (rank) => RANK_WORD[rank] ?? String(rank);
export const rankPlural = (rank) => (rank === 14 ? 'Aces' : rank === 6 ? 'Sixes' : `${rankWord(rank)}s`);

export function buildDeck() {
  return standardDeck();
}

// Every card is dealt. Hands differ by at most one card.
export function dealAll(cards, players) {
  const hands = Array.from({ length: players }, () => []);
  cards.forEach((card, i) => hands[i % players].push(card));
  return hands;
}

// The player holding the ace of spades leads, and the first call is aces.
export function leader(hands) {
  const i = hands.findIndex((hand) => hand.some((c) => c.key === 'spades-14'));
  return i < 0 ? 0 : i;
}

export function sortHand(hand) {
  return hand.sort((a, b) => SUIT_ORDER.indexOf(a.suit) - SUIT_ORDER.indexOf(b.suit) || a.rank - b.rank);
}

// A play of 1–4 cards that really are all the called rank.
export function isTruthful(cards, rank) {
  return cards.length >= MIN_PLAY && cards.length <= MAX_PLAY && cards.every((c) => c.rank === rank);
}

// `ids` names cards in `hand`. Returns those cards, or null when the play is illegal.
export function takePlay(hand, ids) {
  if (!Array.isArray(ids)) return null;
  const uniq = [...new Set(ids)];
  if (uniq.length < MIN_PLAY || uniq.length > MAX_PLAY) return null;
  const cards = uniq.map((id) => hand.find((c) => c.id === id));
  return cards.every(Boolean) ? cards : null;
}

// Who picks the pile up after a call: the caller, when the play was truthful, otherwise the player who laid the cards.
export function pileTaker(truthful) {
  return truthful ? 'caller' : 'player';
}

export const cardName = (card) => `${rankLabel(card.rank)}${SUITS[card.suit].symbol}`;
export const cardsName = (cards) => cards.map(cardName).join(' ');
