// Player pills: the name bars that every game but Monopoly Deal and Pool puts across
// the top of the table (and yours above your cards). One look and one height for all of
// them, whatever's in them; styled by .board.pills in style.css.

import { esc, setBox } from './view.js';
import { icon } from '../ui/icons.js';
import { faceSVG, faceOf } from './face.js';

// Online seats: who's a bot, gone, offline or away (online.js sets p.tag).
const PRESENCE = { '🤖': 'bot', '🚪': 'left', '📴': 'offline', '💤': 'away' };
const PRESENCE_TITLE = { bot: 'A bot is playing this seat', left: 'Left the game', offline: 'Offline', away: 'Away: a bot is playing for them' };

export const presenceOf = (p) => PRESENCE[p.tag] ?? '';

// The inside of a pill: the avatar (their face, with a badge for an online seat's state), the name
// on one line, the mic in voice chat, a You mark on yours, `extra` (marks such as Den
// or Dealer) and the chips on the right.
export function pillHead(p, { mine = false, extra = '', chips = '' } = {}) {
  const st = presenceOf(p);
  const badge = st ? `<i class="presence ${st}" title="${PRESENCE_TITLE[st]}"></i>` : '';
  const you = mine && p.isHuman && p.name.trim().toLowerCase() !== 'you' ? '<span class="you">You</span>' : '';
  return `<span class="avatar">${faceSVG(faceOf(p))}${badge}</span><span class="seat-name">${esc(p.name)}</span><span class="mic"></span>${you}${extra}<span class="chips">${chips}</span>`;
}

// The pill's own classes for an online seat's state (dimmed when gone or offline).
export function markPresence(el, p, w) {
  // A pill folded into the slim bar is just its avatar: no size steps.
  if (w != null) markTier(el, el.classList.contains('dot') ? Infinity : w);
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

// ---------- The slim bar ----------
// Doodle, Wordle, Bingo and Sudoku: the opponents fold into one slim bar of small avatars
// at the top, so the game gets nearly all the height at any count. Each avatar still
// shows what matters at a glance (a gold ring for whose turn, green for got it, a small
// badge in Bingo, the fill in Sudoku). A tap on the bar, or a pull down on it, opens
// the players as a list, best score first (openScoreboard). Returns the bar, a dot for
// each of `k` players and the bar's bottom.
export function slimBar({ k, x0, W, top, small, gap }) {
  if (k <= 0) return { bar: null, dots: [], bottom: top - gap };
  const h = small ? 28 : 32;
  const d = h - 6;
  const g = small ? 7 : 9;
  const chev = 14;
  const padL = 6;
  const padR = 9;
  const bw = Math.min(W, padL + k * d + (k - 1) * g + g + chev + padR);
  const bx = x0 + (W - bw) / 2;
  const dots = Array.from({ length: k }, (_, j) => ({ x: bx + padL + j * (d + g), y: top + 3, w: d, h: d, dot: true }));
  return { bar: { x: bx, y: top, w: bw, h }, dots, bottom: top + h };
}

// The bar itself, behind the avatars (made the first time a game needs it).
export function placeSlim(view, box) {
  let el = view.slimEl;
  if (!el && box) {
    el = view.slimEl = document.createElement('div');
    el.className = 'slim-bar';
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Show players');
    el.title = 'Players';
    el.innerHTML = `<span class="slim-chev">${icon('next')}</span>`;
    view.panelLayer.prepend(el);
  }
  if (!el) return;
  el.classList.toggle('hidden', !box || !view.game);
  if (box) setBox(el, box);
}

// ---------- The scoreboard ----------
// Everyone's pill at full size, kept up to date while it's open. Games with a score
// (a view's scoreOf: higher is better) list the best first, numbered; the rest list you
// first and then the others in turn order. The rows are copies of the pills on the
// table, so they look the same and show the same marks, only with room for all of them.
// From the slim bar it drops down from the top, the way it was pulled.
const SHEET_DROP = ['tier-short', 'tier-mini', 'tier-micro', 'compact', 'dd-off', 'askable', 'chosen', 'dot'];
const BOARD_DROP = new Set(['snap', 'my-turn', 'dd-typing', 'glide', 'asking', 'strip', 'board']);
const SHEET_VARS = ['--head', '--inner', '--mini', '--smini'];
let openSheet = null;

// from: what was tapped or pulled, so a game in teams can list just that side.
export function openScoreboard(view, from = null) {
  if (openSheet || !view.game) return;
  const layer = document.createElement('div');
  layer.className = `modal-backdrop top scoreboard-layer${view.root.classList.contains('slim') ? ' drop' : ''}`;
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
    const { state } = view.game;
    const scored = typeof view.scoreOf === 'function';
    const order = view.panels
      .map((p, i) => ({ p, zi: view.zoneIndex(i), s: scored ? view.scoreOf(state.players[i], state) : 0 }))
      .sort((a, b) => (scored && b.s !== a.s ? b.s - a.s : a.zi - b.zi));
    // Numbered once the scores differ (1, 2, 2, 4 for a tie).
    const ranked = scored && order.some((o) => o.s !== order[0].s);
    // A pill folded into the slim bar comes back at its full height.
    const full = view.geo?.pillH ?? view.geo?.bar ?? view.geo?.head;
    const copy = (p) => {
      const row = p.el.cloneNode(true);
      const dot = row.classList.contains('dot');
      row.classList.remove(...SHEET_DROP);
      const h = dot && full ? `${full}px` : p.el.style.height;
      row.removeAttribute('style');
      for (const v of ['--c', '--prog']) {
        const val = p.el.style.getPropertyValue(v);
        if (val) row.style.setProperty(v, val);
      }
      if (h) row.style.height = h;
      row.removeAttribute('title');
      row.removeAttribute('data-badge');
      return row;
    };
    // Games played in teams (Pool) list each side under its own heading.
    const sections = view.sheetSections?.(from);
    if (sections?.length === 1) {
      // One side's box: just that team, its name as the title.
      const { label, ids } = sections[0];
      title.textContent = `${label} · ${ids.length}`;
      list.replaceChildren(...ids.map((i) => view.panels[i]).filter(Boolean).map(copy));
      return;
    }
    if (sections) {
      list.replaceChildren(...sections.flatMap(({ label, ids }) => {
        const head = document.createElement('div');
        head.className = 'sb-section';
        head.textContent = label;
        return [head, ...ids.map((i) => view.panels[i]).filter(Boolean).map(copy)];
      }));
      return;
    }
    list.replaceChildren(...order.map(({ p, s }) => {
      const row = copy(p);
      if (!ranked) return row;
      const wrap = document.createElement('div');
      wrap.className = 'sb-row';
      const rank = document.createElement('span');
      rank.className = 'sb-rank';
      rank.textContent = String(1 + order.filter((o) => o.s > s).length);
      wrap.append(rank, row);
      return wrap;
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
