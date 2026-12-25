// Doodle rules: one player draws a secret word, everyone else races to guess it.
// Shared by the engine, the server's snapshots and the browser's mirror.
//
// A drawing is a list of strokes { c, w, p }: a colour (index into COLORS), a size
// (index into SIZES) and points as a flat [x, y, x, y, …] list on a canvas WIDTH × HEIGHT
// units, whole numbers. The drawer sends ops:
//   { t: 's', k, c, w, p }  more of stroke k (a new k starts a new stroke)
//   { t: 'u' }              take back the last stroke
//   { t: 'x' }              clear the canvas
import { WORDS } from './words.js';

export const WIDTH = 1000;
export const HEIGHT = 750;
// Pen colours; the white one rubs out (the canvas is white).
export const COLORS = ['#1d1d1f', '#ffffff', '#8a8f98', '#e5383b', '#ff8c1a', '#ffd21f', '#3fbf4a', '#2f80ed', '#8e5be8', '#8b5a2b', '#ff7eb6', '#35d0c4'];
export const ERASER = 1;
// Pen widths in canvas units.
export const SIZES = [6, 14, 32];

// How long the drawer has to draw (and everyone to guess), and to pick a word (seconds).
export const DRAW_SECONDS = 80;
export const PICK_SECONDS = 15;
// How many words the drawer picks from.
export const CHOICES = 3;

// Limits on one drawing, so a stuck pen or a script can't flood the room.
export const MAX_STROKES = 600;
export const MAX_STROKE_POINTS = 1200;
export const MAX_POINTS = 60000;
export const MAX_OPS = 24;

// How many times round the table: everyone draws this many times. Players pick 1 to 5
// ("Rounds" on the start screen and in the lobby); with no pick, fewer the more players.
export const lapsFor = (n) => (n <= 3 ? 3 : n <= 5 ? 2 : 1);
export const LAP_COUNTS = [1, 2, 3, 4, 5];
export const DEFAULT_LAPS = 2;
export const lapCount = (n) => (LAP_COUNTS.includes(n) ? n : DEFAULT_LAPS);

// A guess as it's compared: lower case, letters and single spaces only.
export const normalize = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z ]+/g, '').replace(/\s+/g, ' ').trim() : '');

// One letter off (a typo, a missing or extra letter): "close", told only to the guesser.
export function isClose(guess, word) {
  if (!guess || guess === word || word.length < 4) return false;
  const a = guess;
  const b = word;
  if (Math.abs(a.length - b.length) > 1) return false;
  // Levenshtein distance, stopping once it's past 1.
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > 1) return false;
    prev = cur;
  }
  return prev[b.length] === 1;
}

// The word as guessers see it: a blank for each letter not given away yet, spaces kept.
export function maskWord(word, revealed = []) {
  const shown = new Set(revealed);
  return [...word].map((ch, i) => (ch === ' ' ? ' ' : shown.has(i) ? ch : '_')).join('');
}

// Letters given away as the time runs down: about one in three, never the last one.
export function hintCount(word) {
  const letters = [...word].filter((c) => c !== ' ').length;
  return Math.max(0, Math.min(Math.floor(letters / 3), letters - 1));
}

// When the i-th hint letter shows, as a share of the drawing time gone (from half way).
export const hintAt = (i, count) => 0.45 + (0.4 * (i + 1)) / (count + 1);

// Points: a guesser earns more the sooner they get it; the drawer earns for each
// player who gets it.
export const guessPoints = (leftShare, order) => Math.max(20, Math.round(50 + 200 * leftShare) - 10 * order);
export const drawPoints = (got, guessers) => (got ? Math.round(40 * got + (got === guessers ? 30 : 0)) : 0);

// `count` different words, none used yet this game. Bots only draw words they know
// how to draw (words with a doodle).
export function pickChoices(used, rng = Math.random, { count = CHOICES, drawable = false } = {}) {
  const pool = WORDS.filter((w) => !used.has(w.word) && (!drawable || w.doodle));
  const from = pool.length >= count ? pool : WORDS.filter((w) => !drawable || w.doodle);
  const out = [];
  const bag = [...from];
  while (out.length < count && bag.length) out.push(bag.splice(Math.floor(rng() * bag.length), 1)[0].word);
  return out;
}

export const doodleOf = (word) => WORDS.find((w) => w.word === word)?.doodle ?? null;

const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

// Ops from a browser, cleaned: anything malformed is dropped. Coordinates are clamped
// to the canvas and rounded.
export function cleanOps(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const op of raw.slice(0, MAX_OPS)) {
    if (!op || typeof op !== 'object') continue;
    if (op.t === 'u' || op.t === 'x') {
      out.push({ t: op.t });
      continue;
    }
    if (op.t !== 's' || !Array.isArray(op.p)) continue;
    const k = int(op.k, 0, 2 ** 31);
    const c = int(op.c, 0, COLORS.length - 1);
    const w = int(op.w, 0, SIZES.length - 1);
    if (k == null || c == null || w == null) continue;
    const p = [];
    for (let i = 0; i + 1 < op.p.length && p.length < MAX_STROKE_POINTS * 2; i += 2) {
      const x = op.p[i];
      const y = op.p[i + 1];
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      p.push(Math.round(Math.max(0, Math.min(WIDTH, x))), Math.round(Math.max(0, Math.min(HEIGHT, y))));
    }
    if (p.length) out.push({ t: 's', k, c, w, p });
  }
  return out;
}

// Applies ops to a drawing ({ strokes, open, points }; `open` is the key of the stroke
// still being drawn). Returns the ops that took effect.
export function applyOps(ink, ops) {
  const done = [];
  for (const op of ops) {
    if (op.t === 'x') {
      if (!ink.strokes.length) continue;
      ink.strokes = [];
      ink.open = null;
      ink.points = 0;
      done.push(op);
    } else if (op.t === 'u') {
      const last = ink.strokes.pop();
      if (!last) continue;
      ink.points -= last.p.length / 2;
      ink.open = null;
      done.push(op);
    } else if (op.t === 's') {
      const room = Math.min(MAX_POINTS - ink.points, MAX_STROKE_POINTS) * 2;
      if (room <= 0) continue;
      const last = ink.strokes.at(-1);
      if (last && ink.open === op.k && last.c === op.c && last.w === op.w) {
        const add = op.p.slice(0, Math.max(0, MAX_STROKE_POINTS * 2 - last.p.length));
        if (!add.length) continue;
        last.p.push(...add);
        ink.points += add.length / 2;
        done.push({ ...op, p: add });
      } else {
        if (ink.strokes.length >= MAX_STROKES) continue;
        const p = op.p.slice(0, room);
        ink.strokes.push({ c: op.c, w: op.w, p });
        ink.open = op.k;
        ink.points += p.length / 2;
        done.push({ ...op, p });
      }
    }
  }
  return done;
}

export const emptyInk = () => ({ strokes: [], open: null, points: 0 });

export const copyInk = (ink) => ({ strokes: ink.strokes.map((s) => ({ c: s.c, w: s.w, p: [...s.p] })), open: ink.open, points: ink.points });
