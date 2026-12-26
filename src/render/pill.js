// Player pills: the name bars that every game but Monopoly Deal and Pool puts across
// the top of the table (and yours above your cards). One look and one height for all of
// them, whatever's in them; styled by .board.pills in style.css.

import { esc } from './view.js';
import { icon } from '../ui/icons.js';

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
export function markPresence(el, p, w) {
  if (w != null) markTier(el, w);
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

// ---------- One row, whoever's playing ----------
// Opponents' pills all go in one row of one height, so the game gets the same room with
// two players as with eight. The pills share the row's width (none wider than `pw`),
// and as they narrow each shows less (pillTier): name and every chip, then the name and
// the one chip that matters most, then just the avatar and that chip. Tapping any pill
// opens the scoreboard (openScoreboard) with everything in full.
export function pillStrip({ k, x0, W, top, h, gap, pw }) {
  if (k <= 0) return { bars: [], bottom: top - gap };
  const g = k > 3 ? Math.min(gap, 6) : gap;
  const colW = Math.min(pw, (W - (k - 1) * g) / k);
  const rx = x0 + (W - (k * colW + (k - 1) * g)) / 2;
  const bars = Array.from({ length: k }, (_, j) => ({ x: rx + j * (colW + g), y: top, w: colW, h }));
  return { bars, bottom: top + h };
}

// How much a pill this wide shows: 'full', 'short' (name and the key chips) or 'mini'
// (avatar and the key chips). Under 66px ('micro') the avatar shrinks and the key chip
// loses its background. A game marks its key chips with the class "key".
export const pillTier = (w) => (w >= 170 ? 'full' : w >= 100 ? 'short' : 'mini');

export function markTier(el, w) {
  const tier = pillTier(w);
  el.classList.toggle('tier-short', tier === 'short');
  el.classList.toggle('tier-mini', tier === 'mini');
  // Eight players on a narrow phone: a smaller avatar, and the key chip as bare text.
  el.classList.toggle('tier-micro', w < 66);
}

// ---------- The scoreboard ----------
// Everyone's pill at full size, yours first and then the rest in turn order, kept up to
// date while it's open. The rows are copies of the pills on the table, so they look the
// same and show the same marks, only with room for all of them.
const SHEET_DROP = ['tier-short', 'tier-mini', 'tier-micro', 'compact', 'dd-off', 'askable', 'chosen'];
const BOARD_DROP = new Set(['snap', 'my-turn', 'dd-typing', 'glide', 'asking', 'strip', 'board']);
const SHEET_VARS = ['--head', '--inner', '--mini', '--smini'];
let openSheet = null;

export function openScoreboard(view) {
  if (openSheet || !view.game) return;
  const layer = document.createElement('div');
  layer.className = 'modal-backdrop top scoreboard-layer';
  const box = document.createElement('div');
  box.className = 'modal scoreboard';
  const head = document.createElement('div');
  head.className = 'modal-head';
  const title = document.createElement('h2');
  const x = document.createElement('button');
  x.className = 'icon-x';
  x.title = 'Close';
  x.setAttribute('aria-label', 'Close');
  x.innerHTML = icon('close');
  head.append(title, x);
  const list = document.createElement('div');
  box.append(head, list);
  layer.appendChild(box);
  document.body.appendChild(layer);

  const fill = () => {
    if (!view.game || !view.panels.length) return close();
    const n = view.panels.length;
    title.textContent = `Players · ${n}`;
    list.className = `sb-list board pills ${[...view.root.classList].filter((c) => !BOARD_DROP.has(c)).join(' ')}`;
    for (const v of SHEET_VARS) {
      const val = view.root.style.getPropertyValue(v);
      if (val) list.style.setProperty(v, val);
    }
    const order = view.panels.map((p, i) => ({ p, zi: view.zoneIndex(i) })).sort((a, b) => a.zi - b.zi);
    list.replaceChildren(...order.map(({ p }) => {
      const row = p.el.cloneNode(true);
      row.classList.remove(...SHEET_DROP);
      const h = p.el.style.height;
      row.removeAttribute('style');
      for (const v of ['--c', '--prog']) {
        const val = p.el.style.getPropertyValue(v);
        if (val) row.style.setProperty(v, val);
      }
      if (h) row.style.height = h;
      row.removeAttribute('title');
      return row;
    }));
  };
  let queued = 0;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      fill();
    });
  });
  const onKey = (e) => e.key === 'Escape' && close();
  function close() {
    if (openSheet !== close) return;
    openSheet = null;
    observer.disconnect();
    cancelAnimationFrame(queued);
    document.removeEventListener('keydown', onKey);
    layer.classList.add('leaving');
    setTimeout(() => layer.remove(), 220);
  }
  openSheet = close;
  fill();
  observer.observe(view.panelLayer, { subtree: true, childList: true, attributes: true, characterData: true });
  x.addEventListener('click', close);
  layer.addEventListener('pointerdown', (e) => e.target === layer && close());
  document.addEventListener('keydown', onKey);
}

// Closes the scoreboard if it's open (a game ending or being left).
export const closeScoreboard = () => openSheet?.();
