// The Literature table. Hands sit as in the other card games. The middle is the
// team scoreboard and the questions asked so far, so a player can work out where
// the cards are. On your turn you tap an opponent, then the card you want, or
// open a claim and name who on your team holds each card.
import { TrickView } from './trick-view.js';
import { RATIO, TRAY_PAD, div, setBox, clamp, esc } from './view.js';
import { rankText, suitLook } from './deck-style.js';
import { LITERATURE_BACK } from './textures.js';
import { HALVES, TEAM_NAMES, legalAsks } from '../literature/rules.js';
import { halfLabel, questionLine } from '../ui/literature.js';

export class LiteratureView extends TrickView {
  constructor(container) {
    super(container, { back: LITERATURE_BACK });
    this.root.classList.add('literature');
    this.picking = false;
    this.target = null;
    this.handlers.seat = () => {};
    this.handlers.ask = () => {};
    this.handlers.claim = () => {};
    this.board = div('lit-board hidden', this.panelLayer);
    this.board.addEventListener('click', (e) => {
      const ask = e.target.closest('[data-ask]');
      if (ask) this.handlers.ask(ask.dataset.ask);
      else if (e.target.closest('[data-claim]')) this.handlers.claim();
    });
    this.boardKey = '';
  }

  setPicking(mode) {
    this.picking = mode || false;
    if (!mode) this.target = null;
    this.boardKey = '';
    this.layout();
  }

  buildPanels(game) {
    super.buildPanels(game);
    this.panels.forEach((panel, i) => {
      panel.el.addEventListener('click', () => this.handlers.seat(i));
    });
  }

  detach() {
    this.board.classList.add('hidden');
    this.picking = false;
    this.target = null;
    this.boardKey = '';
    super.detach();
  }

  fit() {
    super.fit();
    const panels = this.geo.panels;
    const oppBottom = Math.max(...panels.slice(1).map((p) => p.y + p.h), this.inset.top);
    const top = oppBottom + 6;
    const below = panels[0].y - 6;
    this.geo.middle = { x: 10, y: top, w: this.size.w - 20, h: Math.max(88, below - top) };
  }

  layout() {
    const game = this.game;
    if (!game) return;
    const { state } = game;
    this.seen.clear();
    const cards = [...state.players.flatMap((p) => p.hand), ...(state.shown ? [state.shown] : [])];
    let fresh = false;
    for (const card of cards) {
      if (!this.cards.has(card.id)) fresh = true;
      this.objFor(card);
    }
    if (fresh && !this.snapping) void this.cardLayer.offsetWidth;
    this.ringsSeen = new Set();

    this.layoutShown(state);
    state.players.forEach((p, i) => {
      const zi = this.zoneIndex(i);
      this.layoutSeat(p, i, zi, state);
      if (zi === 0) this.layoutHand(p, p.isHuman, state.shown);
      else this.layoutOpponentHand(p, zi);
    });
    this.layoutBoard(state);
    this.root.classList.toggle('asking', this.picking === 'ask');
    this.root.classList.toggle('my-turn', this.picking === 'ask');
    this.finishLayout();
  }

  layoutShown(state) {
    if (!state.shown) return;
    const mid = this.geo.middle;
    const w = Math.min(this.geo.trick.w, 78);
    const obj = this.objFor(state.shown);
    obj.zone = { zone: 'shown' };
    this.place(obj, mid.x + mid.w / 2, mid.y + 28 + (w * RATIO) / 2, w, { z: 40 });
  }

  layoutSeat(p, i, zi, state) {
    const r = this.geo.panels[zi];
    const panel = this.panels[i];
    setBox(panel.el, r);
    const mine = zi === 0;
    const asking = this.picking === 'ask' && p.team !== state.players[this.seat]?.team && p.hand.length > 0 && !mine;
    panel.el.classList.toggle('me', mine);
    panel.el.classList.toggle('active', state.current === i && (state.phase === 'ask' || state.phase === 'forced' || state.phase === 'seat'));
    panel.el.classList.toggle('winner', state.phase === 'over' && state.winners.includes(p));
    panel.el.classList.toggle('askable', asking);
    panel.el.classList.toggle('chosen', this.target === i);
    panel.el.classList.toggle('compact', r.w < 220);
    const you = mine && p.isHuman && p.name.trim().toLowerCase() !== 'you' ? '<span class="you">You</span>' : '';
    const tag = p.tag ? `<span class="tag">${p.tag}</span>` : '';
    const initial = [...p.name.trim()][0]?.toUpperCase() ?? '?';
    const team = TEAM_NAMES[p.team] ?? '';
    const count = `<span class="chip" title="Cards in hand"><i class="mini-card"></i>${p.hand.length}</span>`;
    const html = `<span class="avatar">${esc(initial)}</span><span class="seat-name">${tag}${esc(p.name)}</span><span class="mic"></span>${you}<span class="chips"><span class="chip lit-team-chip t${p.team}">${team}</span>${count}</span>`;
    if (html !== panel.html) {
      panel.head.innerHTML = html;
      panel.html = html;
    }
  }

  layoutOpponentHand(p, zi) {
    const shown = this.game.state.shown;
    const hand = p.hand;
    if (shown && hand.includes(shown)) p.hand = hand.filter((c) => c !== shown);
    super.layoutOpponentHand(p, zi);
    p.hand = hand;
  }

  layoutHand(p, mine, shown) {
    const g = this.geo.hand;
    const cards = shown ? p.hand.filter((c) => c !== shown) : p.hand;
    const n = cards.length;
    const cw = g.cw;
    const ch = cw * RATIO;
    const rows = this.handRows(Math.max(n, 1), g.x1 - g.x0, cw);
    const perRow = Math.ceil(n / rows) || 1;
    const step = perRow > 1 ? Math.min(cw * 0.78, (g.x1 - g.x0 - 2 * TRAY_PAD - cw) / (perRow - 1)) : 0;
    const span = cw + step * Math.max(perRow - 1, 0);
    const trayW = this.geo.portrait ? g.x1 - g.x0 : Math.min(g.x1 - g.x0, Math.max(span, cw * 3) + 2 * TRAY_PAD);
    const cx = clamp(this.size.w / 2, g.x0 + trayW / 2, g.x1 - trayW / 2);
    setBox(this.tray, { x: cx - trayW / 2, y: g.top, w: trayW, h: g.h });
    cards.forEach((card, idx) => {
      const row = rows === 2 && idx >= perRow ? 1 : 0;
      const i = row ? idx - perRow : idx;
      const m = row ? n - perRow : Math.min(n, perRow);
      const x = cx - (cw + step * (m - 1)) / 2 + cw / 2 + i * step;
      const t = m > 1 ? (i - (m - 1) / 2) / ((m - 1) / 2) : 0;
      const y = rows === 2 ? (row ? g.top + g.h - TRAY_PAD - ch / 2 : g.top + TRAY_PAD + ch / 2) : g.top + g.h / 2 + (t * t - 0.5) * 0.04 * ch;
      const rot = rows === 2 ? 0 : t * 0.55 * Math.min(m, 8);
      const obj = this.objFor(card);
      obj.zone = { zone: mine ? 'hand' : 'ohand', playerId: p.id };
      this.place(obj, x, y, cw, { rot, z: 600 + row * 40 + i, up: mine && !card.hidden });
    });
  }

  layoutBoard(state) {
    const mid = this.geo.middle;
    const showCard = !!state.shown;
    const cap = Math.min(mid.h, this.geo.portrait ? mid.h : 440);
    const box = showCard ? { x: mid.x, y: mid.y + 64, w: mid.w, h: Math.max(48, Math.min(cap, mid.h - 64)) } : { x: mid.x, y: mid.y, w: mid.w, h: cap };
    setBox(this.board, box);
    this.board.classList.toggle('hidden', state.phase === 'setup');
    const me = state.players[this.seat];
    const asks = this.picking === 'ask' && me ? legalAsks(me, state.players).filter((a) => a.target === this.target) : [];
    const key = JSON.stringify({
      books: state.books.map((b) => [b.key, b.winner, b.result]),
      q: state.questions.length,
      last: state.questions.at(-1)?.key,
      hit: state.questions.at(-1)?.hit,
      scores: state.scores,
      target: this.target,
      picking: this.picking,
      asks: asks.map((a) => a.key),
      seat: this.seat,
      team: me?.team,
    });
    if (key === this.boardKey) return;
    this.boardKey = key;
    const teams = [0, 1].map((team) => {
      const books = HALVES.map((half) => {
        const book = state.books.find((b) => b.key === half.key);
        const cls = !book ? '' : book.result === 'cancelled' ? 'dead' : book.winner === team ? 'won' : 'lost';
        return `<span class="lit-book ${cls}">${esc(halfLabel(half))}</span>`;
      }).join('');
      const mine = me && me.team === team ? ' me' : '';
      return `<section class="lit-team${mine}"><h3>${TEAM_NAMES[team]} <b>${state.scores[team]}</b></h3><div class="lit-books">${books}</div></section>`;
    }).join('');
    const lines = state.questions.map((q) => {
      const cls = q.hit ? 'hit' : 'miss';
      return `<div class="${cls}">${esc(questionLine(state, q, this.seat))}</div>`;
    }).join('') || '<div class="muted">Questions show up here.</div>';
    const groups = new Map();
    for (const ask of asks) {
      const half = HALVES.find((h) => h.cards.includes(ask.key));
      if (!half) continue;
      if (!groups.has(half)) groups.set(half, []);
      groups.get(half).push(ask);
    }
    const askButtons = [...groups.entries()].map(([half, list]) => `<div class="lit-ask-group"><span class="lit-ask-label">${esc(halfLabel(half))}</span><span class="lit-ask">${list.map((a) => `<button type="button" data-ask="${esc(a.key)}"><b>${esc(rankText(a.rank))}</b><i class="suit ${esc(a.suit)}">${suitLook(a.suit).symbol}&#xFE0E;</i></button>`).join('')}</span></div>`).join('');
    const askRow = this.picking === 'ask'
      ? `<div class="lit-actions"><button type="button" class="primary" data-claim>Claim a half-suit</button>${this.target == null ? '<span class="lit-hint">Tap an opponent who still has cards</span>' : askButtons ? `<div class="lit-asks">${askButtons}</div>` : '<span class="lit-hint">No card to ask them for</span>'}</div>`
      : '';
    this.board.innerHTML = `<div class="lit-scores">${teams}</div><div class="lit-log">${lines}</div>${askRow}`;
    const log = this.board.querySelector('.lit-log');
    if (log) log.scrollTop = log.scrollHeight;
  }
}
