// Player pills: the name bars that every game but Monopoly Deal and Pool puts across
// the top of the table (and yours above your cards). One look and one height for all of
// them, whatever's in them; styled by .board.pills in style.css.

import { esc } from './view.js';

// Online seats: who's a bot, gone, offline or away (online.js sets p.tag).
const PRESENCE = { '🤖': 'bot', '🚪': 'left', '📴': 'offline', '💤': 'away' };
const PRESENCE_TITLE = { bot: 'A bot is playing this seat', left: 'Left the game', offline: 'Offline', away: 'Away: a bot is playing for them' };

export const presenceOf = (p) => PRESENCE[p.tag] ?? '';

// The inside of a pill: the avatar (with a badge for an online seat's state), the name
// on one line, the mic in voice chat, a You mark on yours, `extra` (marks such as Den
// or Dealer) and the chips on the right.
export function pillHead(p, { mine = false, extra = '', chips = '' } = {}) {
  const st = presenceOf(p);
  const badge = st ? `<i class="presence ${st}" title="${PRESENCE_TITLE[st]}"></i>` : '';
  const you = mine && p.isHuman && p.name.trim().toLowerCase() !== 'you' ? '<span class="you">You</span>' : '';
  const initial = [...p.name.trim()][0]?.toUpperCase() ?? '?';
  return `<span class="avatar">${esc(initial)}${badge}</span><span class="seat-name">${esc(p.name)}</span><span class="mic"></span>${you}${extra}<span class="chips">${chips}</span>`;
}

// The pill's own classes for an online seat's state (dimmed when gone or offline).
export function markPresence(el, p) {
  const st = presenceOf(p);
  for (const s of ['bot', 'left', 'offline', 'away']) el.classList.toggle(`is-${s}`, st === s);
}

// How wide a pill is: one width for every pill in a game, yours included, so none is
// fatter than the rest. Long names end in "…". Phones always fit two to a row.
export const pillWidth = (small, W) => Math.min(W, small ? Math.min(224, (W - 8) / 2) : 240);

// Places `k` pills, each `pw` wide and `h` tall, in rows from `top`, centred across `W`
// from `x0`: as many to a row as fit (`perRow` caps it), the rows as even as they can be,
// fuller rows first. `rowGap` (default `gap`) goes between rows: Poker leaves room for the
// cards that hang under each pill. Returns the boxes and the bottom of the last row.
export function pillRows({ k, x0, W, top, h, gap, pw, perRow = Infinity, rowGap = gap }) {
  if (k <= 0) return { bars: [], bottom: top - gap };
  const colW = Math.min(pw, W);
  const per = Math.max(1, Math.min(k, perRow, Math.floor((W + gap) / (colW + gap))));
  const rows = Math.ceil(k / per);
  const bars = [];
  let i = 0;
  for (let r = 0; r < rows; r++) {
    const n = Math.ceil((k - i) / (rows - r));
    const rx = x0 + (W - (n * colW + (n - 1) * gap)) / 2;
    for (let j = 0; j < n; j++, i++) bars.push({ x: rx + j * (colW + gap), y: top + r * (h + rowGap), w: colW, h });
  }
  return { bars, bottom: top + rows * (h + rowGap) - rowGap };
}

// Your pill: the same width, centred in the span it sits in.
export const mePill = (x, span, y, pw, h) => {
  const w = Math.min(pw, span);
  return { x: x + (span - w) / 2, y, w, h };
};
