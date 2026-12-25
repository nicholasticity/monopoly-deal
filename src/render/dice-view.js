// The Liar's dice table: a pill per player across the top with their dice under it
// (cups down until a call lifts them), the bid in the middle, and your own dice along
// the bottom with the bidding controls under them: a face, how many, then Bid or Liar!
import { TableView, AVATARS, div, setBox, clamp, esc } from './view.js';
import { pillHead, pillRows, pillWidth, mePill, markPresence } from './pill.js';
import { bidFaces, countFace, minQty, isRaise, canRaise, faceWord } from '../dice/rules.js';

const colorOf = (i) => AVATARS[i % AVATARS.length];
// Pip spots on a 3 × 3 grid, numbered 1–9 left to right, top to bottom.
const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

// A die's inside: its pips. Face 0 is a die still under its cup.
export const pips = (face) => (PIPS[face] ?? []).map((n) => `<b class="pip p${n}"></b>`).join('');
export const dieHTML = (face, cls = '') => `<i class="die f${face}${cls ? ` ${cls}` : ''}">${pips(face)}</i>`;
// A bid in a line of text: "4 ×" and a small die.
export const bidHTML = (bid) => `<span class="dbid">${bid.qty}<small>×</small>${dieHTML(bid.face, 'mini')}</span>`;

export class DiceView extends TableView {
  constructor(container) {
    super(container);
    this.root.classList.add('liarsdice', 'pills');
    for (const { spot, label } of Object.values(this.spots)) {
      spot.classList.add('hidden');
      label.classList.add('hidden');
    }
    this.tray.classList.add('hidden');
    this.handlers.bid = () => {};
    this.handlers.liar = () => {};
    // Set while it's your bid: { qty, face }.
    this.draft = null;
    this.picking = false;

    // Everyone's dice: a row under each pill.
    this.rows = [];
    // The bid in the middle.
    this.boardEl = div('dice-board hidden', this.panelLayer);
    this.labelEl = div('db-label', this.boardEl);
    this.bigEl = div('db-big', this.boardEl);
    this.subEl = div('db-sub', this.boardEl);
    this.historyEl = div('db-history', this.boardEl);
    this.boardKey = '';
    this.bigKey = '';

    // Your dice, and the controls under them.
    this.trayEl = div('dice-tray hidden', this.panelLayer);
    this.mineEl = div('dice-mine', this.trayEl);
    this.mineKey = '';
    this.controlsEl = div('dice-controls', this.trayEl);
    this.facesEl = div('dc-faces', this.controlsEl);
    this.facesEl.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-face]');
      if (b) this.pickFace(Number(b.dataset.face));
    });
    const row = div('dc-row', this.controlsEl);
    const stepper = div('dc-stepper', row);
    this.minusBtn = button('ghost dc-step', '−', () => this.step(-1));
    this.qtyEl = div('dc-qty', null);
    this.plusBtn = button('ghost dc-step', '+', () => this.step(1));
    this.minusBtn.setAttribute('aria-label', 'Fewer');
    this.plusBtn.setAttribute('aria-label', 'More');
    stepper.append(this.minusBtn, this.qtyEl, this.plusBtn);
    this.liarBtn = button('dc-liar', 'Liar!', () => this.picking && this.handlers.liar());
    this.bidBtn = button('primary dc-bid', 'Bid', () => this.picking && this.draft && this.handlers.bid({ ...this.draft }));
    row.append(this.liarBtn, this.bidBtn);
    this.facesKey = '';
  }

  // No deck and discard counts in the HUD.
  showPiles() {}

  buildPanels(game) {
    for (const p of this.panels) p.el.remove();
    for (const r of this.rows) r.el.remove();
    this.panels = game.state.players.map((p, i) => {
      const el = div('seat-panel', this.panelLayer);
      el.style.setProperty('--c', colorOf(i));
      return { el, head: div('seat-head', el), html: '' };
    });
    this.rows = game.state.players.map((p, i) => {
      const el = div('dice-row', this.panelLayer);
      el.style.setProperty('--c', colorOf(i));
      return { el, key: '' };
    });
  }

  detach() {
    this.draft = null;
    this.picking = false;
    for (const r of this.rows) r.el.remove();
    this.rows = [];
    this.boardEl.classList.add('hidden');
    this.trayEl.classList.add('hidden');
    this.mineKey = this.bigKey = this.boardKey = this.facesKey = '';
    super.detach();
  }

  // ---------- your bid ----------

  // Your turn to bid (true) or not (false). A fresh draft starts at the lowest raise
  // on the last bid's face, or, opening, on the face you hold most of.
  setPicking(on) {
    this.picking = !!on;
    const state = this.game?.state;
    const me = state?.players[this.seat];
    if (on && state && me) {
      const faces = bidFaces(state.wild);
      let face = state.bid?.face;
      if (!face) face = faces.reduce((best, f) => (countFace(me.dice, f, state.wild) > countFace(me.dice, best, state.wild) ? f : best), faces.at(-1));
      // Can't go on with that face at all (the bid is already at every die): the highest face that still can.
      if (minQty(face, state.bid) > state.total) face = faces.find((f) => minQty(f, state.bid) <= state.total) ?? face;
      // Opening, start near how many there are likely to be (yours plus a share of the
      // rest), so it's a tap or two of − or + rather than a dozen.
      const hidden = state.total - me.dice.length;
      const likely = Math.floor(countFace(me.dice, face, state.wild) + hidden / (state.wild ? 3 : 6));
      const qty = state.bid ? minQty(face, state.bid) : clamp(likely, 1, state.total);
      this.draft = { qty: Math.min(qty, state.total), face };
    } else this.draft = null;
    this.layout();
  }

  pickFace(face) {
    const state = this.game?.state;
    if (!this.picking || !this.draft || !state) return;
    const lo = minQty(face, state.bid);
    if (lo > state.total) return;
    this.draft = { face, qty: clamp(Math.max(this.draft.qty, lo), lo, state.total) };
    this.layout();
  }

  step(d) {
    const state = this.game?.state;
    if (!this.picking || !this.draft || !state) return;
    const lo = minQty(this.draft.face, state.bid);
    this.draft = { ...this.draft, qty: clamp(this.draft.qty + d, lo, state.total) };
    this.layout();
  }

  // ---------- geometry ----------

  // Opponents' pills across the top, each with its row of dice hanging under it; your
  // dice and the controls in a tray at the bottom with your pill above; the bid in
  // between. Wide screens keep the tray to a column in the middle.
  fit() {
    const { w, h } = this.size;
    const ins = this.inset;
    const portrait = ins.portrait;
    const n = this.game?.state.players.length ?? 4;
    const k = Math.max(1, n - 1);
    const small = w < 700 || h < 540;
    // Short screens (a phone on its side, a small laptop window) squeeze the tray.
    const short = h < 620;
    const pad = small ? 8 : 14;
    const gap = small ? 8 : 12;
    const head = small ? 30 : 36;
    const bottomGap = small ? 10 : 16;
    const x0 = pad;
    const W = w - 2 * pad;
    const top = ins.top + 6;
    const pillW = pillWidth(small, W);
    // The dice under each pill: five fit in the pill's width.
    const pip = clamp(Math.floor((pillW - 24) / 5 - 4), 14, small ? 20 : 24);
    const hang = pip + 6;
    const { bars, bottom: oppBottom } = pillRows({ k, x0, W, top, h: head, gap, pw: pillW, rowGap: gap + hang });

    // The tray: your dice, then the face picker and the Bid / Liar! row.
    const trayW = Math.min(W, 560);
    const trayX = x0 + (W - trayW) / 2;
    const tpad = small ? 8 : 12;
    const die = clamp(Math.floor((trayW - 2 * tpad - 4 * 10) / 5), 34, short ? 46 : 60);
    const ctrl = short ? 38 : small ? 44 : 48;
    const me = this.game?.state.players[this.seat];
    const controls = !!me?.isHuman;
    const trayH = tpad * 2 + die + (controls ? gap + ctrl * 2 + gap : 0);
    const tray = { x: trayX, y: h - bottomGap - trayH, w: trayW, h: trayH };
    const above = portrait ? ins.bottom : gap;
    const mine = mePill(x0, W, tray.y - above - head, pillW, head);
    const areaTop = oppBottom + hang + gap;
    const board = { x: x0, y: areaTop, w: W, h: Math.max(70, mine.y - gap - areaTop) };

    const hand = { x0, x1: x0 + W, top: tray.y, h: trayH, cw: 0, visible: h - tray.y };
    const spot = { x: w / 2, y: h / 2, w: 0 };
    this.geo = { portrait, head, side: 0, lead: head, inner: 6, panels: [mine, ...bars], hand, dock: h - mine.y, deck: spot, discard: spot, tray, board, pip, hang, die, ctrl, tpad };
    this.layoutKey = `dice:${portrait ? 'tall' : 'wide'}:${n}`;
    this.root.style.setProperty('--head', `${head}px`);
    this.root.style.setProperty('--inner', '6px');
    this.root.style.setProperty('--side', '0px');
    this.root.style.setProperty('--pip', `${pip}px`);
    this.root.style.setProperty('--die', `${die}px`);
    this.root.style.setProperty('--ctrl', `${ctrl}px`);
    this.root.classList.toggle('small', small);
    this.root.classList.toggle('short', short);
    this.root.classList.remove('bars');
  }

  // ---------- layout ----------

  layout() {
    const game = this.game;
    // The base constructor lays out before this one has built its parts.
    if (!this.trayEl) return;
    this.boardEl.classList.toggle('hidden', !game);
    this.trayEl.classList.toggle('hidden', !game);
    if (!game) return;
    const { state } = game;
    state.players.forEach((p, i) => {
      const zi = this.zoneIndex(i);
      this.layoutPanel(p, i, zi);
      this.layoutRow(p, i, zi);
    });
    this.layoutBoard(state);
    this.layoutTray(state);
    this.root.classList.toggle('my-turn', this.picking);
  }

  layoutPanel(p, i, zi) {
    const r = this.geo.panels[zi];
    const panel = this.panels[i];
    const { state } = this.game;
    setBox(panel.el, r);
    const mine = zi === 0;
    panel.el.classList.toggle('me', mine);
    panel.el.classList.toggle('active', state.phase === 'bid' && state.caller == null && state.current === i);
    panel.el.classList.toggle('winner', state.phase === 'over' && state.winners.includes(p));
    panel.el.classList.toggle('compact', r.w < 240);
    panel.el.classList.toggle('out', !!p.out);
    markPresence(panel.el, p);
    const top = state.bid && state.bid.by === i && state.phase !== 'between' && state.phase !== 'roll';
    const bid = p.bid && state.phase !== 'between' && state.phase !== 'roll' ? `<span class="chip dbid-chip${top ? ' top' : ''}" title="Their bid">${bidHTML(p.bid)}</span>` : '';
    const count = p.out ? '<span class="chip out" title="Out of dice">Out</span>' : `<span class="chip" title="Dice left">${dieHTML(0, 'mini cup')}${p.count}</span>`;
    const html = pillHead(p, { mine, chips: `${bid}${count}` });
    if (html !== panel.html) {
      panel.head.innerHTML = html;
      panel.html = html;
    }
  }

  // A player's dice under their pill: cups down, unless they're yours or the cups are up.
  layoutRow(p, i, zi) {
    const row = this.rows[i];
    if (!row) return;
    const { state } = this.game;
    const mine = zi === 0;
    // Yours are in the tray.
    if (mine) {
      row.el.classList.add('hidden');
      return;
    }
    const r = this.geo.panels[zi];
    setBox(row.el, { x: r.x, y: r.y + r.h + 4, w: r.w, h: this.geo.pip + 2 });
    row.el.classList.remove('hidden');
    const html = this.diceHTML(p, i, state);
    if (html !== row.key) {
      row.key = html;
      row.el.innerHTML = html;
    }
    row.el.classList.toggle('rolling', state.phase === 'roll' && !p.out);
  }

  // A player's dice: faces where they can be seen (theirs, yours, or every die once the
  // cups are up), lit up when they count towards a called bid.
  diceHTML(p, i, state) {
    if (p.out) return '';
    const reveal = state.phase === 'reveal' && state.bid;
    // Solo, the game holds everyone's dice: only yours show until the cups come up.
    const visible = reveal || (i === this.seat && p.isHuman);
    const shown = visible && p.dice.length === p.count ? p.dice : [];
    const out = [];
    const counts = (f) => reveal && countFace([f], state.bid.face, state.wild);
    // The die about to go: one of the loser's that doesn't count, so the count stays plain.
    let lost = -1;
    if (reveal && state.loser === i) {
      lost = p.count - 1;
      for (let j = shown.length - 1; j >= 0; j--) if (!counts(shown[j])) { lost = j; break; }
    }
    for (let j = 0; j < p.count; j++) {
      const face = shown[j] ?? 0;
      let cls = face ? '' : 'cup';
      if (reveal && face) cls = counts(face) ? 'hit' : 'miss';
      if (j === lost) cls += ' lost';
      out.push(dieHTML(face, cls.trim()));
    }
    return out.join('');
  }

  layoutBoard(state) {
    const b = this.geo.board;
    setBox(this.boardEl, b);
    const name = (i, cap = true) => (i === this.seat && state.players[i]?.isHuman ? (cap ? 'You' : 'you') : `<b>${esc(state.players[i]?.name ?? '')}</b>`);
    const verb = (i, third, base) => (i === this.seat && state.players[i]?.isHuman ? base : third);
    let label = '';
    let big = '';
    let sub = '';
    let tone = '';
    const bid = state.bid;
    const wild = state.wild ? ' · ones wild' : '';
    const dice = `${state.total} ${state.total === 1 ? 'die' : 'dice'} on the table${wild}`;
    if (state.phase === 'setup') label = 'Getting the cups out…';
    else if (state.phase === 'roll') {
      label = `Round ${state.round}`;
      big = `<span class="db-rolling">${dieHTML(5)}${dieHTML(2)}</span>`;
      sub = 'Everyone rolls…';
    } else if (state.phase === 'bid') {
      if (!bid) {
        label = state.current === this.seat && state.players[this.seat]?.isHuman ? 'Your opening bid' : `${name(state.current)} opens the bidding`;
        big = '<span class="db-empty">?</span>';
      } else if (state.caller != null) {
        label = `${name(state.caller)} ${verb(state.caller, 'calls', 'call')} liar!`;
        big = bidHTML(bid);
      } else {
        label = `${name(bid.by)} ${verb(bid.by, 'bids', 'bid')}`;
        big = bidHTML(bid);
      }
      sub = dice;
    } else if (state.phase === 'reveal' && bid) {
      const honest = state.counted >= bid.qty;
      tone = honest ? 'honest' : 'short';
      label = `${name(state.caller)} called liar`;
      big = `<span class="dbid count">${state.counted}<small>×</small>${dieHTML(bid.face, 'mini')}</span>`;
      const lost = `${name(state.loser)} ${verb(state.loser, 'loses', 'lose')} a die`;
      sub = `Bid ${bid.qty} ${faceWord(bid.face, bid.qty)}: ${honest ? 'it stands' : 'short'}. ${lost}.`;
    } else if (state.phase === 'between') {
      label = `Round ${state.round + 1} next`;
      big = '<span class="db-empty">…</span>';
      sub = dice;
    } else if (state.phase === 'over') {
      const w = state.winners[0];
      label = w ? `${name(w.id)} ${verb(w.id, 'wins', 'win')}` : 'Game over';
      big = w ? `<span class="db-trophy">🏆</span>` : '';
      sub = 'The last one with dice';
    }
    // Earlier bids this round, oldest first, in their bidders' colours.
    const earlier = state.phase === 'bid' || state.phase === 'reveal' ? state.bids.slice(0, -1).slice(-8) : [];
    const history = earlier.map((x) => `<span class="db-past" style="--c: ${colorOf(x.by)}">${bidHTML(x)}</span>`).join('');
    const key = `${label}|${sub}|${history}|${tone}`;
    if (key !== this.boardKey) {
      this.boardKey = key;
      this.labelEl.innerHTML = label;
      this.subEl.innerHTML = sub;
      this.historyEl.innerHTML = history;
      this.boardEl.classList.toggle('honest', tone === 'honest');
      this.boardEl.classList.toggle('short', tone === 'short');
    }
    if (big !== this.bigKey) {
      this.bigKey = big;
      this.bigEl.innerHTML = big;
      // Pop a new bid in.
      this.bigEl.classList.remove('pop');
      if (big) {
        void this.bigEl.offsetWidth;
        this.bigEl.classList.add('pop');
      }
    }
    this.boardEl.classList.toggle('compact', b.h < 150);
  }

  layoutTray(state) {
    const t = this.geo.tray;
    setBox(this.trayEl, t);
    const me = state.players[this.seat];
    const human = !!me?.isHuman;
    this.trayEl.classList.toggle('spectate', !human);
    let mine = '';
    if (me && me.out) mine = '<span class="dm-note">You’re out of dice. Watch how it ends.</span>';
    else if (me) mine = this.diceHTML(me, this.seat, state);
    if (!human && me && !me.out) mine = `<span class="dm-note">Watching ${esc(me.name)}</span>`;
    if (mine !== this.mineKey) {
      this.mineKey = mine;
      this.mineEl.innerHTML = mine;
    }
    this.mineEl.classList.toggle('rolling', state.phase === 'roll' && !!me && !me.out);
    this.controlsEl.classList.toggle('hidden', !human);
    if (!human) return;

    // The face picker and the stepper: live on your bid, greyed out otherwise.
    const on = this.picking && !!this.draft;
    this.controlsEl.classList.toggle('idle', !on);
    const faces = bidFaces(state.wild);
    const opts = { wild: state.wild, total: state.total };
    const draft = this.draft;
    const facesKey = `${faces.join('')}|${on ? `${draft.face}:${draft.qty}` : '-'}|${state.bid ? `${state.bid.qty}x${state.bid.face}` : ''}|${state.total}`;
    if (facesKey !== this.facesKey) {
      this.facesKey = facesKey;
      this.facesEl.innerHTML = faces
        .map((f) => {
          const able = on && minQty(f, state.bid) <= state.total;
          return `<button type="button" class="dc-face${on && draft.face === f ? ' on' : ''}" data-face="${f}"${able ? '' : ' disabled'} aria-label="${faceWord(f)}">${dieHTML(f)}</button>`;
        })
        .join('');
    }
    const qty = on ? String(draft.qty) : '–';
    if (this.qtyEl.textContent !== qty) this.qtyEl.textContent = qty;
    const lo = on ? minQty(draft.face, state.bid) : 0;
    this.minusBtn.disabled = !on || draft.qty <= lo;
    this.plusBtn.disabled = !on || draft.qty >= state.total;
    this.bidBtn.disabled = !on || !isRaise(draft, state.bid, opts) || !canRaise(state.bid, opts);
    this.liarBtn.disabled = !this.picking || !state.bid;
    const label = on && isRaise(draft, state.bid, opts) ? `Bid ${draft.qty} ${faceWord(draft.face, draft.qty)}` : 'Bid';
    if (this.bidBtn.textContent !== label) this.bidBtn.textContent = label;
  }
}

function button(cls, text, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}
