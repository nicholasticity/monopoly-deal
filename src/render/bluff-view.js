// The Bluff table: your hand along the bottom, everyone else's cards in their
// avatar, and the face-down pile in the middle under the rank now due. On your
// turn the cards you tap lift, then Play lays them. After a call the last cards
// turn face up.
import { TrickView } from './trick-view.js';
import { RATIO, TRAY_PAD, div, setBox, clamp } from './view.js';
import { BLUFF_BACK } from './textures.js';
import { calledRank } from '../ui/bluff.js';

const FAN = 0.46;

export class BluffView extends TrickView {
  constructor(container) {
    super(container, { back: BLUFF_BACK });
    this.root.classList.add('bluff');
    this.picked = new Set();
    this.picking = false;
    this.handlers.play = () => {};
    this.handlers.doubt = () => {};
    this.banner = div('bluff-banner hidden', this.panelLayer);
    this.rankEl = div('bluff-rank', this.banner);
    this.pileEl = div('bluff-pile', this.banner);
    this.noteEl = div('bluff-note', this.banner);
    this.actionsEl = div('lc-actions hidden', this.panelLayer);
    this.hintEl = div('lc-hint', this.actionsEl);
    this.playBtn = document.createElement('button');
    this.playBtn.className = 'primary lc-show';
    this.playBtn.textContent = 'Play';
    this.playBtn.addEventListener('click', () => this.handlers.play());
    this.passBtn = document.createElement('button');
    this.passBtn.className = 'ghost lc-show';
    this.passBtn.textContent = 'Pass';
    this.passBtn.addEventListener('click', () => this.handlers.doubt(false));
    this.bluffBtn = document.createElement('button');
    this.bluffBtn.className = 'primary lc-show bluff-call';
    this.bluffBtn.textContent = 'Bluff!';
    this.bluffBtn.addEventListener('click', () => this.handlers.doubt(true));
    this.actionsEl.append(this.hintEl, this.passBtn, this.bluffBtn, this.playBtn);
  }

  setPicking(mode) {
    this.picking = mode || false;
    this.picked.clear();
    this.layout();
  }

  toggle(id) {
    if (this.picking !== 'lay') return;
    if (this.picked.has(id)) this.picked.delete(id);
    else if (this.picked.size < 4) this.picked.add(id);
    this.layout();
  }

  detach() {
    this.banner.classList.add('hidden');
    this.actionsEl.classList.add('hidden');
    this.picking = false;
    this.picked.clear();
    super.detach();
  }

  fit() {
    super.fit();
    const panels = this.geo.panels;
    const oppBottom = Math.max(...panels.slice(1).map((p) => p.y + p.h), this.inset.top);
    const top = oppBottom + 8;
    const below = panels[0].y - 8;
    this.geo.middle = { x: 8, y: top, w: this.size.w - 16, h: Math.max(72, below - top) };
  }

  layout() {
    const game = this.game;
    if (!game) return;
    const { state } = game;
    this.seen.clear();
    const cards = [...state.pile, ...state.players.flatMap((p) => p.hand)];
    let fresh = false;
    for (const card of cards) {
      if (!this.cards.has(card.id)) fresh = true;
      this.objFor(card);
    }
    if (fresh && !this.snapping) void this.cardLayer.offsetWidth;
    this.ringsSeen = new Set();
    const me = state.players[this.seat];
    for (const id of this.picked) if (!me?.hand.some((c) => c.id === id)) this.picked.delete(id);

    this.layoutPile(state);
    state.players.forEach((p, i) => {
      const zi = this.zoneIndex(i);
      this.layoutSeat(p, i, zi, state);
      if (zi === 0) this.layoutHand(p, p.isHuman);
      else this.layoutOpponentHand(p, zi);
    });
    this.layoutActions(state, me);
    this.root.classList.toggle('my-turn', !!this.picking);
    this.finishLayout();
  }

  layoutPile(state) {
    const mid = this.geo.middle;
    const w = Math.min(this.geo.trick.w, mid.w / 6, 86);
    const ch = w * RATIO;
    const cx = mid.x + mid.w / 2;
    const cy = mid.y + mid.h * 0.58;
    const reveal = state.phase === 'reveal';
    const face = new Set(reveal ? (state.lastPlay?.cards ?? []).map((c) => c.id) : []);
    const down = state.pile.filter((c) => !face.has(c.id));
    down.forEach((card, i) => {
      const obj = this.objFor(card);
      obj.zone = { zone: 'pile' };
      const lift = Math.min(i, 16) * 0.28;
      this.place(obj, cx - lift * 0.35, cy - lift, w, { up: false, z: 20 + i });
    });
    const up = state.pile.filter((c) => face.has(c.id));
    const span = w * (1 + FAN * Math.max(up.length - 1, 0));
    up.forEach((card, k) => {
      const obj = this.objFor(card);
      obj.zone = { zone: 'pile' };
      this.place(obj, cx - span / 2 + w / 2 + k * FAN * w, cy - ch * 0.85, w, { z: 80 + k });
    });

    this.banner.classList.toggle('hidden', state.phase === 'setup');
    const call = calledRank(state.rank);
    if (this.rankEl.textContent !== call) this.rankEl.textContent = call;
    const pile = state.pile.length ? `Pile · ${state.pile.length}` : 'Pile empty';
    if (this.pileEl.textContent !== pile) this.pileEl.textContent = pile;
    let note = '';
    if (state.phase === 'reveal' && state.caller != null) note = state.truthful ? `Truly ${call}` : 'A bluff';
    else if (state.phase === 'play' || state.phase === 'call') note = `Call ${call}`;
    if (this.noteEl.textContent !== note) this.noteEl.textContent = note;
    setBox(this.banner, { x: mid.x, y: mid.y, w: mid.w, h: Math.min(52, mid.h * 0.28) });
  }

  layoutSeat(p, i, zi, state) {
    const r = this.geo.panels[zi];
    const panel = this.panels[i];
    setBox(panel.el, r);
    const mine = zi === 0;
    panel.el.classList.toggle('me', mine);
    panel.el.classList.toggle('active', state.current === i && (state.phase === 'play' || state.phase === 'call'));
    panel.el.classList.toggle('winner', state.phase === 'over' && state.winners.includes(p));
    panel.el.classList.toggle('compact', r.w < 240);
    const you = mine && p.isHuman && p.name.trim().toLowerCase() !== 'you' ? '<span class="you">You</span>' : '';
    const tag = p.tag ? `<span class="tag">${p.tag}</span>` : '';
    const initial = [...p.name.trim()][0]?.toUpperCase() ?? '?';
    const lead = state.actor === i && state.phase !== 'over' && state.phase !== 'deal' ? '<span class="den-pill">Laid</span>' : '';
    const count = mine && p.isHuman && state.phase !== 'over' ? '' : `<span class="chip" title="Cards in hand"><i class="mini-card"></i>${p.hand.length}</span>`;
    const html = `<span class="avatar">${initial}</span><span class="seat-name">${tag}${esc(p.name)}</span><span class="mic"></span>${you}${lead}<span class="chips">${count}</span>`;
    if (html !== panel.html) {
      panel.head.innerHTML = html;
      panel.html = html;
    }
  }

  layoutHand(p, mine) {
    const g = this.geo.hand;
    const cards = p.hand;
    const n = cards.length;
    const cw = g.cw;
    const ch = cw * RATIO;
    const rows = this.handRows(Math.max(n, 1), g.x1 - g.x0, cw);
    const perRow = Math.ceil(n / rows) || 1;
    const edge = this.geo.portrait ? 8 : 0;
    const step = perRow > 1 ? Math.min(cw * 0.72, (g.x1 - g.x0 - 2 * (TRAY_PAD + edge) - cw) / (perRow - 1)) : 0;
    const span = cw + step * Math.max(perRow - 1, 0);
    const trayW = this.geo.portrait ? g.x1 - g.x0 : Math.min(g.x1 - g.x0, Math.max(span, cw * 3) + 2 * TRAY_PAD);
    const cx = clamp(this.size.w / 2, g.x0 + trayW / 2, g.x1 - trayW / 2);
    setBox(this.tray, { x: cx - trayW / 2, y: g.top, w: trayW, h: g.h });
    const show = mine && stateOpen(this.game.state);
    cards.forEach((card, idx) => {
      const row = rows === 2 && idx >= perRow ? 1 : 0;
      const i = row ? idx - perRow : idx;
      const m = row ? n - perRow : Math.min(n, perRow);
      const x = cx - (cw + step * (m - 1)) / 2 + cw / 2 + i * step;
      const t = m > 1 ? (i - (m - 1) / 2) / ((m - 1) / 2) : 0;
      let y = rows === 2 ? (row ? g.top + g.h - TRAY_PAD - ch / 2 : g.top + TRAY_PAD + ch / 2) : g.top + g.h / 2 + (t * t - 0.5) * 0.04 * ch;
      let rot = rows === 2 ? 0 : t * 0.6 * Math.min(m, 8);
      let z = 600 + row * 40 + i;
      const picked = mine && this.picked.has(card.id);
      if (picked) {
        y -= ch * (this.geo.portrait ? 0.1 : 0.16);
        rot = 0;
        z = 700 + i;
      }
      const obj = this.objFor(card);
      obj.zone = { zone: mine ? 'hand' : 'ohand', playerId: p.id };
      this.place(obj, x, y, cw, { rot, z, up: show && !card.hidden });
      obj.el.classList.toggle('picked', picked);
    });
  }

  layoutActions(state, me) {
    const lay = this.picking === 'lay' && !!me;
    const doubt = this.picking === 'doubt';
    this.actionsEl.classList.toggle('hidden', !lay && !doubt);
    this.playBtn.classList.toggle('hidden', !lay);
    this.passBtn.classList.toggle('hidden', !doubt);
    this.bluffBtn.classList.toggle('hidden', !doubt);
    if (!lay && !doubt) return;
    const bar = this.geo.panels[0];
    const h = 40;
    setBox(this.actionsEl, { x: bar.x, y: bar.y - h - 6, w: bar.w, h });
    const n = this.picked.size;
    const hint = doubt ? 'Was that really the rank they called?' : !n ? 'Tap 1 to 4 cards, then Play' : n === 1 ? '1 card selected' : `${n} cards selected`;
    if (this.hintEl.textContent !== hint) this.hintEl.textContent = hint;
    this.hintEl.classList.toggle('ready', lay && n >= 1 && n <= 4);
  }
}

function stateOpen(state) {
  return state.phase !== 'setup';
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
