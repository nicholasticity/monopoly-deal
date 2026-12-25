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

// Places `k` pills of height `h` in rows from `top`, across `W` from `x0`. Phones: two
// to a row (`three`: three once there are more than four, for a game whose pills carry
// little), and every row spans the full width, so there's never a lone pill floating in
// the middle. Wide screens: one row (two once
// there are more than four), each pill at most `max` wide, centred. `rowGap` (default
// three quarters of `gap`) goes between rows: Poker leaves room for the cards that hang under each pill.
// Returns the boxes and the bottom of the last row.
export function pillRows({ k, x0, W, top, h, gap, portrait, max = Infinity, rowGap = Math.round(gap * 0.75), three = false }) {
  if (k <= 0) return { bars: [], bottom: top - gap };
  const per = portrait ? (three && k > 4 ? 3 : Math.min(k, 2)) : k > 4 ? Math.ceil(k / 2) : k;
  const rows = Math.ceil(k / per);
  const wideW = Math.min((W - (per - 1) * gap) / per, max);
  const bars = [];
  let i = 0;
  for (let r = 0; r < rows; r++) {
    // As even as the rows can be, fuller rows first (3 + 2 rather than 3 + 1 + 1).
    const n = Math.ceil((k - i) / (rows - r));
    const colW = portrait ? (W - (n - 1) * gap) / n : wideW;
    const rx = x0 + (W - (n * colW + (n - 1) * gap)) / 2;
    for (let j = 0; j < n; j++, i++) bars.push({ x: rx + j * (colW + gap), y: top + r * (h + rowGap), w: colW, h });
  }
  return { bars, bottom: top + rows * (h + rowGap) - rowGap };
}
