// Drawing a player's face, and which face sits in which seat of the game on the table.
// A face is drawn in ink over the avatar's own disc (its colour comes from CSS, --c), so
// it reads from a 16px dot in the slim bar to the big one in the builder: bold strokes,
// solid shapes, nothing thin. Everything stays inside the circle.

import { FACE_COLOURS, parseFace, botFace, seatColours, randomFace, faceKey } from '../game/faces.js';

const INK = '#1d1608';
const PAPER = '#fff6e0';
const GOLD = '#ffd75e';
const RED = '#ef476f';

const line = (d, w = 1.9) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const fill = (d, f = INK, w = 0) => `<path d="${d}" fill="${f}"${w ? ` stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"` : ''}/>`;
const dot = (x, y, r, f = INK) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;

// Eyes sit on y = 15.5, either side of the middle (x 11.5 and 20.5).
const EYE_ART = [
  () => dot(11.5, 15.5, 2.3) + dot(20.5, 15.5, 2.3),
  () => `<circle cx="11.5" cy="15.2" r="3.7" fill="${PAPER}" stroke="${INK}" stroke-width="1.1"/><circle cx="20.5" cy="15.2" r="3.7" fill="${PAPER}" stroke="${INK}" stroke-width="1.1"/>` + dot(12.2, 15.8, 1.9) + dot(21.2, 15.8, 1.9),
  () => line('M8.8 16.8 Q11.5 12.6 14.2 16.8') + line('M17.8 16.8 Q20.5 12.6 23.2 16.8'),
  () => line('M8.8 14.8 Q11.5 18 14.2 14.8') + line('M17.8 14.8 Q20.5 18 23.2 14.8'),
  () => dot(11.5, 15.5, 2.3) + line('M17.8 16.6 Q20.5 13.4 23.2 16.6'),
  () => fill('M6.8 12.6 H15 Q15.2 18.4 11 18.4 Q6.8 18.4 6.8 12.6 Z M17 12.6 H25.2 Q25.2 18.4 21 18.4 Q16.8 18.4 17 12.6 Z') + line('M15 13.4 H17', 1.6) + fill('M8.6 13.8 L10.4 13.8 L9 16 Z', PAPER),
  () => line('M9.4 13.4 L13.6 17.6 M13.6 13.4 L9.4 17.6', 1.8) + line('M18.4 13.4 L22.6 17.6 M22.6 13.4 L18.4 17.6', 1.8),
  () => `<circle cx="11.5" cy="15.5" r="2.9" fill="none" stroke="${INK}" stroke-width="1.6"/><circle cx="20.5" cy="15.5" r="2.9" fill="none" stroke="${INK}" stroke-width="1.6"/>` + dot(11.5, 15.5, 1.1) + dot(20.5, 15.5, 1.1),
];

// Mouths sit round y = 22.5.
const MOUTH_ART = [
  () => line('M11.2 21 Q16 26.2 20.8 21'),
  () => fill('M10.4 20.6 H21.6 Q21.4 27 16 27 Q10.6 27 10.4 20.6 Z') + fill('M13.2 24.9 Q16 23.2 18.8 24.9 Q17.6 26.4 16 26.4 Q14.4 26.4 13.2 24.9 Z', RED),
  () => `<ellipse cx="16" cy="23" rx="2.4" ry="2.9" fill="${INK}"/>`,
  () => line('M12.2 22.6 H19.8', 2),
  () => fill('M14.4 22.6 V24.6 Q14.4 26.6 16.2 26.6 Q18 26.6 18 24.6 V22.6 Z', RED, 1) + line('M11.2 21.4 Q16 25 20.8 21.4'),
  () => `<rect x="10.6" y="20.2" width="10.8" height="5.4" rx="2" fill="${PAPER}" stroke="${INK}" stroke-width="1.5"/>` + line('M16 20.4 V25.4 M10.8 22.9 H21.2', 1),
  () => line('M11.6 22.8 Q16.6 24.4 20.6 20.4'),
  () => line('M10.8 21.4 Q13.4 24.6 16 21.6 Q18.6 24.6 21.2 21.4', 1.8),
];

// Hats keep to the top of the disc (y 1 to 11), clear of the eyes.
const HAT_ART = [
  () => '',
  () => fill('M9 10.4 L8.6 4.2 L12.4 7.2 L16 2.6 L19.6 7.2 L23.4 4.2 L23 10.4 Z', GOLD, 1.2) + dot(16, 7.4, 1.1, RED),
  () => fill('M8.4 10.4 Q8.4 2.6 16 2.6 Q23.6 2.6 23.6 10.4 Z') + fill('M15 9.2 H27.6 Q28.4 11 26.6 11 H15 Z') + dot(16, 3.2, 1.1, PAPER),
  () => fill('M8.2 9.6 Q8.2 3.4 16 3.4 Q23.8 3.4 23.8 9.6 Z', PAPER, 1.2) + `<rect x="7.4" y="8.4" width="17.2" height="3.2" rx="1.6" fill="${INK}"/>` + `<circle cx="16" cy="2.9" r="2.1" fill="${PAPER}" stroke="${INK}" stroke-width="1.2"/>`,
  () => fill('M11.6 10.8 L16 1.4 L20.4 10.8 Z', PAPER, 1.2) + line('M13.2 7.4 L17.8 5 M12.4 9.6 L19.4 6.2', 1.3) + dot(16, 1.8, 1.3, RED),
  () => `<g transform="translate(16 6.6) scale(1.25) translate(-16 -6.6)">${fill('M16 6.6 L10.2 3 L10.2 10.2 Z M16 6.6 L21.8 3 L21.8 10.2 Z')}<circle cx="16" cy="6.6" r="1.8" fill="${PAPER}" stroke="${INK}" stroke-width="1"/></g>`,
  () => fill('M8.4 10.4 Q6 5 8.8 2.4 Q9.6 6.4 12.8 8.6 Z M23.6 10.4 Q26 5 23.2 2.4 Q22.4 6.4 19.2 8.6 Z', PAPER, 1.2),
  () => `<ellipse cx="16" cy="4.6" rx="6.6" ry="2.2" fill="none" stroke="${INK}" stroke-width="3.2"/><ellipse cx="16" cy="4.6" rx="6.6" ry="2.2" fill="none" stroke="${GOLD}" stroke-width="1.6"/>`,
];

// The face as SVG, to sit inside an .avatar (which paints the disc).
export function faceSVG(face) {
  const f = typeof face === 'string' ? parseFace(face) : face;
  if (!f) return '';
  // Eyes and mouth a touch larger than drawn, round the middle of the face, so they hold up small.
  return `<svg class="pface" viewBox="0 0 32 32" aria-hidden="true">${HAT_ART[f.h]()}<g transform="translate(16 19) scale(1.1) translate(-16 -19)">${EYE_ART[f.e]()}${MOUTH_ART[f.m]()}</g></svg>`;
}

// ---------- your own face ----------

const KEY = 'md-face';
// Yours, kept on this device. The first time, a random one (kept, so it stays yours).
export function myFace() {
  let f = null;
  try { f = parseFace(localStorage.getItem(KEY)); } catch { /* no storage */ }
  if (!f) {
    f = randomFace();
    saveMyFace(f);
  }
  return f;
}
export function saveMyFace(f) {
  try { localStorage.setItem(KEY, faceKey(f)); } catch { /* no storage */ }
}
export const myFaceKey = () => faceKey(myFace());

// ---------- the game on the table ----------

// The seat colours every view reads (as AVATARS, by seat). setSeatFaces() rewrites them
// for each game; with no faces they're the plain order.
export const SEAT_COLOURS = [...FACE_COLOURS];
const seatFaces = [];

// `faces[i]` is seat i's face (an object or its string); a missing one gets a face from the name.
export function setSeatFaces(list) {
  seatFaces.length = 0;
  for (const x of list) seatFaces.push((typeof x.face === 'string' ? parseFace(x.face) : x.face) ?? botFace(x.name));
  const pad = Math.max(0, SEAT_COLOURS.length - seatFaces.length);
  const cols = seatColours([...seatFaces, ...Array(pad).fill(null)]);
  for (let i = 0; i < SEAT_COLOURS.length; i++) SEAT_COLOURS[i] = cols[i];
}

// The face for a player on the table: by their seat, or from their name.
export const faceOf = (p) => (Number.isInteger(p?.id) && seatFaces[p.id]) || botFace(p?.name);
