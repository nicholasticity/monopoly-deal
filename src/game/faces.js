// Player characters: a face each player builds from a colour, eyes, a mouth and a hat.
// Plain data, shared by the browser and the server. A face travels as a short string,
// "colour-eyes-mouth-hat" (each a number), so a room can pass it on as it is.

// The colours are the seat colours: in a game, your face's colour is your colour
// everywhere (your pill, Bingo calls, Sudoku's ring), unless a player who sat down
// before you has it already.
export const FACE_COLOURS = ['#f5b83d', '#4fb3ff', '#ff6b8b', '#5fd68a', '#b48cff', '#ff9a3c', '#35d0c4', '#c6e35a'];
export const EYES = ['Dots', 'Big', 'Happy', 'Sleepy', 'Wink', 'Shades', 'Cross', 'Rings'];
export const MOUTHS = ['Smile', 'Grin', 'Oh', 'Flat', 'Tongue', 'Teeth', 'Smirk', 'Cat'];
export const HATS = ['None', 'Crown', 'Cap', 'Beanie', 'Party', 'Bow', 'Horns', 'Halo'];

export const PARTS = { c: FACE_COLOURS.length, e: EYES.length, m: MOUTHS.length, h: HATS.length };

export const faceKey = (f) => `${f.c}-${f.e}-${f.m}-${f.h}`;

// A face from its string, or null if it isn't one.
export function parseFace(s) {
  const m = /^(\d)-(\d)-(\d)-(\d)$/.exec(String(s ?? ''));
  if (!m) return null;
  const [c, e, mo, h] = m.slice(1).map(Number);
  if (c >= PARTS.c || e >= PARTS.e || mo >= PARTS.m || h >= PARTS.h) return null;
  return { c, e, m: mo, h };
}

// The string form, checked: what a room keeps for a player (null when it isn't a face).
export const cleanFace = (s) => (parseFace(s) ? String(s) : null);

const pick = (n, rnd) => Math.floor(rnd() * n);
export function randomFace(rnd = Math.random) {
  // Hats are a treat: about one in three faces starts with none.
  return { c: pick(PARTS.c, rnd), e: pick(PARTS.e, rnd), m: pick(PARTS.m, rnd), h: rnd() < 0.3 ? 0 : 1 + pick(PARTS.h - 1, rnd) };
}

// The computer players' own faces, one to suit each name.
const BOT_FACES = {
  'Rich Uncle Pennybags': '0-0-6-1',
  'Lady Luck': '2-4-0-5',
  'The Baron': '4-5-3-2',
  'Madame Mortgage': '6-3-6-7',
  'Monty Mogul': '5-1-1-3',
  'Penny Profit': '3-2-4-4',
  'Captain Cash': '1-6-5-2',
  'Duke of Deeds': '7-7-2-6',
};

// Any other name (a bot past the eighth, an old client) gets a face of its own from its letters.
export function botFace(name = '') {
  if (BOT_FACES[name]) return parseFace(BOT_FACES[name]);
  let h = 2166136261;
  for (const ch of String(name)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  let s = h || 1;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) >>> 0), (s % 10007) / 10007);
  return randomFace(rnd);
}

// Seat colours for a game: each seat gets its face's colour unless an earlier seat has
// it, then the first colour still free. Never two seats the same colour (up to eight).
export function seatColours(faces) {
  const used = new Set();
  const out = faces.map((f) => {
    const want = f ? FACE_COLOURS[f.c] : null;
    if (want && !used.has(want)) {
      used.add(want);
      return want;
    }
    return null;
  });
  return out.map((c) => {
    if (c) return c;
    const free = FACE_COLOURS.find((x) => !used.has(x)) ?? FACE_COLOURS[0];
    used.add(free);
    return free;
  });
}
