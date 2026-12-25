// Liar's dice: everyone rolls five dice under a cup and keeps them hidden. In turn,
// players bid on how many dice of one face are on the whole table ("four 5s"). Each
// bid must top the last one: more dice, or the same number of a higher face. Instead
// of bidding you can call the last bid a lie. Then every cup is lifted: if the bid
// was short, the bidder loses a die; if there were at least that many, the caller
// does. Lose all your dice and you're out. The last player with dice wins.
//
// Ones are wild by default: they count as every face, so nobody bids on ones. With
// plain ones, a one is just a one, and ones can be bid on like any face.

export const START_DICE = 5;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const FACES = [1, 2, 3, 4, 5, 6];
// The two ways ones count. Wild is the default.
export const ONES = { wild: { name: 'Wild', hint: 'Ones count as every face, so nobody bids on ones.' }, plain: { name: 'Plain', hint: 'Ones are just ones, and can be bid on like any face.' } };
export const DEFAULT_ONES = 'wild';
export const onesOf = (key) => (ONES[key] ? key : DEFAULT_ONES);

// The faces a bid can name.
export const bidFaces = (wild) => (wild ? FACES.slice(1) : FACES);

export function roll(n, rng = Math.random) {
  return Array.from({ length: n }, () => 1 + Math.floor(rng() * 6)).sort((a, b) => a - b);
}

// How many dice in `dice` count towards `face`.
export function countFace(dice, face, wild) {
  return dice.filter((d) => d === face || (wild && d === 1 && face !== 1)).length;
}

// Whether `bid` tops `prev` (null: the round's first bid). `total` is every die in play.
export function isRaise(bid, prev, { wild, total }) {
  if (!bid || !Number.isInteger(bid.qty) || !Number.isInteger(bid.face)) return false;
  if (!bidFaces(wild).includes(bid.face) || bid.qty < 1 || bid.qty > total) return false;
  if (!prev) return true;
  return bid.qty > prev.qty || (bid.qty === prev.qty && bid.face > prev.face);
}

// The fewest dice of `face` that top `prev` (null: one).
export function minQty(face, prev) {
  if (!prev) return 1;
  return face > prev.face ? prev.qty : prev.qty + 1;
}

// Whether any bid can still top `prev`.
export function canRaise(prev, { wild, total }) {
  return bidFaces(wild).some((f) => minQty(f, prev) <= total);
}

// Reads a player's answer: { bid: { qty, face } } or { liar: true }. null if it won't do.
export function parseMove(v, prev, opts) {
  if (!v || typeof v !== 'object') return null;
  if (v.liar === true) return prev ? { liar: true } : null;
  const bid = v.bid && { qty: v.bid.qty, face: v.bid.face };
  return isRaise(bid, prev, opts) ? { bid } : null;
}

// Words for a face, one or many: "5", "5s"; "six", "sixes".
const NAMES = { 1: ['one', 'ones'], 2: ['two', 'twos'], 3: ['three', 'threes'], 4: ['four', 'fours'], 5: ['five', 'fives'], 6: ['six', 'sixes'] };
export const faceWord = (face, n = 2) => NAMES[face]?.[n === 1 ? 0 : 1] ?? String(face);
export const bidText = (bid) => `${bid.qty} ${faceWord(bid.face, bid.qty)}`;
