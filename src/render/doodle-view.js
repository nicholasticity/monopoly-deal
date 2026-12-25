// The Doodle table, built on the Monopoly Deal one but with no cards: a bar per
// opponent (their points, and whether they're drawing or have guessed it), your bar
// with the clock, the word (or its blanks) over the canvas, and beside or under it
// the guesses so far with a box to type yours, or for the drawer, the pens.
//
// Drawing happens here. Your pen goes to the 'draw' handler in batches (main.js hands
// them to the game, or online to the server); the word you pick goes to the function
// offerWords was given; a guess goes to the 'guess' handler, which says whether it
// was taken.
import { TableView, AVATARS, div, setBox, clamp, r1, esc } from './view.js';
import { WIDTH, HEIGHT, COLORS, SIZES, ERASER } from '../doodle/rules.js';
import { wordFor } from '../ui/doodle.js';

// Widest an opponent's bar gets on wide screens (px).
const BAR_MAX = 260;
// How often your pen's points go out while you draw (ms). Online rooms allow a dozen
// messages a second in all, so a few a second leaves room for chat and voice.
const FLUSH_MS = 160;
// Fewest canvas units between two points of a stroke (the rest are dropped).
const MIN_STEP = 3;
// How long the table goes on expecting a phone's keyboard after you tap the box, while
// none shows up yet (ms); how long the screen has to stay still before the table fits
// itself to the keyboard (ms), so a keyboard sliding up moves it once, not on every
// step; and how long the move into or out of typing takes (keep in sync with style.css).
const GUESS_MS = 1500;
const SETTLE_MS = 200;
const GLIDE_MS = 280;
// Room left for a phone's keyboard the first time, before its height is known: a bit
// more than most take, so the box starts out above it and the page needn't slide.
const KEYBOARD_GUESS = { tall: 0.5, wide: 0.6 };
const TOUCH = globalThis.matchMedia?.('(pointer: coarse)');
// Where the keyboard's height on this screen is kept between visits.
const KEYBOARD_KEY = 'md-keyboard';

const colorOf = (i) => AVATARS[i % AVATARS.length];
const clock = (ms) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function button(cls, parent, html, title = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.innerHTML = html;
  if (title) b.title = title;
  parent.appendChild(b);
  return b;
}

// Strokes onto a 2D context scaled to the canvas units.
function paint(ctx, strokes, scale) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    const p = s.p;
    if (!p.length) continue;
    ctx.strokeStyle = COLORS[s.c] ?? COLORS[0];
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = (SIZES[s.w] ?? SIZES[0]) * scale;
    if (p.length === 2) {
      ctx.beginPath();
      ctx.arc(p[0] * scale, p[1] * scale, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(p[0] * scale, p[1] * scale);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * scale, p[i + 1] * scale);
    ctx.stroke();
  }
}

export class DoodleView extends TableView {
  constructor(container) {
    super(container);
    this.root.classList.add('doodle');
    for (const { spot, label } of Object.values(this.spots)) {
      spot.classList.add('hidden');
      label.classList.add('hidden');
    }
    this.tray.classList.add('hidden');
    this.handlers.draw = () => {};
    this.handlers.guess = () => false;
    this.handlers.got = () => {};
    // Online the box doubles as the room's chat whenever you aren't guessing: chatOn says
    // whether there's a room to talk to, and chat sends a line to it.
    this.handlers.chatOn = () => false;
    this.handlers.chat = () => {};
    // The room's chat lines since this game began, each placed after the feed line that
    // was newest when it came.
    this.chatLines = [];
    this.color = 0;
    this.penSize = 1;
    this.queued = null;
    this.pickFn = null;
    this.choices = null;
    this.inkKey = '';
    this.feedKey = '';
    this.wordKey = '';
    this.turnSeen = 0;
    this.gotSeen = false;

    // The word, or its blanks, and how many letters.
    this.wordEl = div('dd-word hidden', this.panelLayer);
    // The canvas: the drawing so far, with your stroke in progress on top.
    this.paperEl = div('dd-paper hidden', this.panelLayer);
    this.paperEl.setAttribute('role', 'img');
    this.paperEl.setAttribute('aria-label', 'Drawing');
    this.canvas = document.createElement('canvas');
    this.live = document.createElement('canvas');
    this.live.className = 'live';
    this.paperEl.append(this.canvas, this.live);
    this.overEl = div('dd-over hidden', this.paperEl);

    // The pens (for the drawer).
    // The colours, then the pen sizes with undo and clear: on phones, a row each.
    this.toolsEl = div('dd-tools hidden', this.panelLayer);
    const colorsEl = div('dd-colors', this.toolsEl);
    const pensEl = div('dd-pens', this.toolsEl);
    this.swatches = COLORS.map((c, i) => {
      const b = button(`dd-swatch${i === ERASER ? ' eraser' : ''}`, colorsEl, i === ERASER ? '⌫' : '', i === ERASER ? 'Rubber' : '');
      b.style.setProperty('--sw', c);
      b.addEventListener('click', () => {
        this.color = i;
        this.layoutTools();
      });
      return b;
    });
    this.sizeBtns = SIZES.map((sz, i) => {
      const b = button('dd-size', pensEl, `<i style="--d: ${4 + i * 5}px"></i>`, ['Thin', 'Medium', 'Thick'][i]);
      b.addEventListener('click', () => {
        this.penSize = i;
        this.layoutTools();
      });
      return b;
    });
    button('dd-act', pensEl, '↶', 'Undo').addEventListener('click', () => this.send([{ t: 'u' }]));
    button('dd-act', pensEl, '🗑', 'Clear').addEventListener('click', () => this.send([{ t: 'x' }]));

    // The guesses so far, and your box.
    this.sideEl = div('dd-side hidden', this.panelLayer);
    this.feedEl = div('dd-feed', this.sideEl);
    this.formEl = document.createElement('form');
    this.formEl.className = 'dd-form';
    this.input = document.createElement('input');
    this.input.maxLength = 40;
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    this.input.setAttribute('autocapitalize', 'off');
    this.input.placeholder = 'Type your guess';
    const go = button('primary', this.formEl, 'Guess');
    go.type = 'submit';
    this.formEl.prepend(this.input);
    this.sideEl.appendChild(this.formEl);
    // Tapping Guess keeps the box focused, so a phone's keyboard stays up for the next try.
    go.addEventListener('mousedown', (e) => {
      if (document.activeElement === this.input) e.preventDefault();
    });
    // While a phone's keyboard is up, the table lays itself out in what's left of the
    // screen (see typingBand).
    // On a phone the table moves as soon as you tap the box, before the keyboard is up,
    // so the page doesn't slide and then the table move again.
    const tapped = () => {
      this.tappedAt = Date.now();
      this.refit();
      clearTimeout(this.guessTimer);
      // Once the keyboard has had time to arrive, fit it exactly (a small glide, and only
      // the first time on a screen: after that its height is known).
      this.guessTimer = setTimeout(() => {
        if (document.activeElement === this.input) this.glide();
        this.refit();
      }, GUESS_MS + 50);
    };
    this.input.addEventListener('focus', tapped);
    this.input.addEventListener('click', tapped);
    this.input.addEventListener('blur', () => this.refit());
    const moved = () => {
      if (document.activeElement !== this.input && !this.geo?.typing) return;
      clearTimeout(this.settleTimer);
      this.settleTimer = setTimeout(() => this.refit(), SETTLE_MS);
    };
    globalThis.visualViewport?.addEventListener('resize', moved);
    globalThis.visualViewport?.addEventListener('scroll', moved);
    // The time left, beside the word while you type.
    this.clockEl = div('dd-clock hidden', this.panelLayer);
    this.formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitGuess();
    });

    this.pen = null;
    this.paperEl.addEventListener('pointerdown', (e) => this.penDown(e));
    this.paperEl.addEventListener('pointermove', (e) => this.penMove(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.paperEl.addEventListener(type, () => this.penUp());
    // The clock in your bar.
    this.tick = setInterval(() => this.game && !this.root.hidden && this.layoutClock(), 250);
  }

  get me() {
    return this.game?.state.players[this.seat] ?? null;
  }

  // It's your turn to draw, and the drawing is on.
  get canDraw() {
    const { state } = this.game ?? {};
    return !!this.me?.isHuman && state?.phase === 'draw' && state.drawer === this.seat;
  }

  // The box takes text: a guess, or online, a line for the room's chat.
  get canType() {
    return this.canGuess || (!!this.me?.isHuman && !!this.handlers.chatOn());
  }

  get canGuess() {
    const { state } = this.game ?? {};
    return !!this.me?.isHuman && state?.phase === 'draw' && state.drawer !== this.seat && !this.me.guessed;
  }

  // The human controller: the words to pick from (null to take them away), and what to
  // call with the pick.
  offerWords(choices, fn = null) {
    this.choices = choices;
    this.pickFn = fn;
    this.layout();
  }

  // ---------- typing ----------

  // Lays the table out again on the next frame.
  refit() {
    if (this.refitting) return;
    this.refitting = true;
    requestAnimationFrame(() => {
      this.refitting = false;
      if (this.root.hidden || !this.game) {
        document.body.classList.remove('dd-typing');
        return;
      }
      this.resize();
    });
  }

  // Going into or out of typing, the word, the drawing and the guesses glide to their
  // new places and the bars fade; any other change (the keyboard settling) is instant,
  // so nothing bounces.
  glide() {
    this.root.classList.add('glide');
    clearTimeout(this.glideTimer);
    this.glideTimer = setTimeout(() => this.root.classList.remove('glide'), GLIDE_MS + 60);
  }

  snap(fn) {
    if (this.root.classList.contains('glide')) fn();
    else super.snap(fn);
  }

  // While Doodle is up, Android's Chrome makes the page shorter for the keyboard rather
  // than sliding it up under it, so the page never moves on its own.
  setKeyboardMode(on) {
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    const base = meta.content.replace(/,\s*interactive-widget=[\w-]+/, '');
    const want = on ? `${base}, interactive-widget=resizes-content` : base;
    if (meta.content !== want) meta.content = want;
  }

  // While you type a guess and a phone's keyboard covers part of the screen: the band
  // (top and bottom, in the table's pixels) still showing, or null. Phones either slide
  // the page up under the keyboard (the band is what the visual viewport shows) or
  // shrink it (the table itself gets shorter than it was before you started typing).
  typingBand() {
    const { w, h } = this.size;
    const typing = !!this.input && document.activeElement === this.input && this.canType;
    if (!typing) {
      // How tall the table is with no keyboard up (not while you type in the chat).
      if (!document.activeElement?.matches?.('input, textarea') || this.tall?.w !== w) this.tall = { w, h };
      return null;
    }
    const vv = globalThis.visualViewport;
    let y0 = 0;
    let y1 = h;
    if (vv && Math.abs((vv.scale ?? 1) - 1) < 0.05) {
      const top = this.container.getBoundingClientRect().top;
      y0 = clamp(vv.offsetTop - top, 0, h);
      y1 = clamp(vv.offsetTop - top + vv.height, y0, h);
    }
    const full = this.tall?.w === w ? this.tall.h : h;
    const shrunk = h < full - 80;
    const up = y1 - y0 <= h - 80 || shrunk;
    // Just tapped on a phone: leave room for a keyboard as tall as last time (or a guess)
    // until it has had time to arrive, so the table moves once, as you tap, and not again
    // as the keyboard slides up. A keyboard taller than that is let in at once.
    if (TOUCH?.matches && Date.now() - (this.tappedAt ?? 0) < GUESS_MS) {
      if (this.keyboard === undefined) {
        try {
          this.keyboard = JSON.parse(localStorage.getItem(KEYBOARD_KEY));
        } catch {
          this.keyboard = null;
        }
      }
      const k = this.keyboard;
      const guess = k?.w === w && k?.h === full ? k.kb : Math.round(full * (full > w ? KEYBOARD_GUESS.tall : KEYBOARD_GUESS.wide));
      return { y0, y1: clamp(Math.min(y1, full - guess), y0 + 160, h) };
    }
    if (!up) return null;
    // The keyboard is up: remember how tall it was on this screen, for next time.
    const kb = full - (y1 - y0);
    if (this.keyboard?.kb !== kb || this.keyboard?.h !== full) {
      this.keyboard = { w, h: full, kb };
      try {
        localStorage.setItem(KEYBOARD_KEY, JSON.stringify(this.keyboard));
      } catch {}
    }
    return { y0, y1 };
  }

  // Typing on a phone: the bars and the status line go, and the word, the drawing, the
  // last few guesses and your box fill the band the keyboard leaves. The drawing sits
  // over the guesses, or beside them when that leaves it bigger (phones on their side).
  fitTyping(band, x0, W, gap, wordH, formH) {
    const y0 = band.y0 + 6;
    const H = band.y1 - 6 - y0;
    const feedH = 46;
    const clockW = 58;
    const ratio = WIDTH / HEIGHT;
    const stackW = Math.max(80, Math.min(W, (H - wordH - gap - feedH - gap - formH - gap) * ratio));
    const sideW = clamp(W * 0.36, 170, 300);
    const besideW = Math.max(80, Math.min(W - sideW - gap, (H - wordH - gap) * ratio));
    // The word and the clock run across the top, over the drawing and the guesses both.
    let paper;
    let side;
    let row;
    if (besideW > stackW * 1.15) {
      const total = besideW + gap + sideW;
      const px = x0 + (W - total) / 2;
      paper = { x: px, y: y0 + wordH + gap, w: besideW, h: besideW / ratio };
      side = { x: px + besideW + gap, y: paper.y, w: sideW, h: y0 + H - paper.y };
      row = { x: px, w: total };
    } else {
      const px = x0 + (W - stackW) / 2;
      paper = { x: px, y: y0 + wordH + gap, w: stackW, h: stackW / ratio };
      const sy = paper.y + paper.h + gap;
      side = { x: x0, y: sy, w: W, h: Math.max(formH, y0 + H - sy) };
      row = { x: x0, w: W };
    }
    const word = { x: row.x, y: y0, w: row.w - clockW - 6, h: wordH };
    const clockBox = { x: row.x + row.w - clockW, y: y0, w: clockW, h: wordH };
    return { paper, side, word, clockBox };
  }

  // ---------- guessing ----------

  submitGuess() {
    const text = this.input.value.trim();
    if (!text || !this.canType) return;
    this.input.value = '';
    if (!this.canGuess) {
      this.handlers.chat(text);
      return;
    }
    // Online, between one guess and the server asking for the next, it waits.
    if (!this.handlers.guess(text)) this.queued = text;
  }

  // A line from the room's chat, shown among the guesses.
  addChat(entry) {
    if (!this.game || entry.system) return;
    const feed = this.game.state.feed;
    this.chatLines.push({ ...entry, after: feed.length ? feed[feed.length - 1].no : 0 });
    if (this.chatLines.length > 40) this.chatLines.shift();
    if (!this.root.hidden) this.layoutSide(this.game.state);
  }

  // The human controller has just been asked for a guess: one typed already?
  takeQueued() {
    const text = this.queued;
    this.queued = null;
    return text;
  }

  // ---------- drawing ----------

  toCanvas(e) {
    const r = this.canvas.getBoundingClientRect();
    const k = WIDTH / Math.max(1, r.width);
    return [clamp(Math.round((e.clientX - r.left) * k), 0, WIDTH), clamp(Math.round((e.clientY - r.top) * k), 0, HEIGHT)];
  }

  penDown(e) {
    if (!this.canDraw || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    this.paperEl.setPointerCapture?.(e.pointerId);
    const [x, y] = this.toCanvas(e);
    this.pen = { id: e.pointerId, k: Math.floor(Math.random() * 2 ** 30), c: this.color, w: this.penSize, out: [x, y], last: [x, y], tail: [x, y] };
    this.drawLive();
    this.flushSoon();
  }

  penMove(e) {
    const pen = this.pen;
    if (!pen || e.pointerId !== pen.id) return;
    if (!this.canDraw) return this.penUp();
    for (const ev of e.getCoalescedEvents?.() ?? [e]) {
      const [x, y] = this.toCanvas(ev);
      if (Math.hypot(x - pen.last[0], y - pen.last[1]) < MIN_STEP) continue;
      pen.out.push(x, y);
      pen.tail.push(x, y);
      pen.last = [x, y];
    }
    this.drawLive();
    this.flushSoon();
  }

  penUp() {
    if (!this.pen) return;
    this.flush();
    this.pen = null;
    this.drawLive();
  }

  flushSoon() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, FLUSH_MS);
  }

  // Sends the points not sent yet. The next batch starts where this one ended, so the
  // line has no gaps.
  flush() {
    clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const pen = this.pen;
    if (!pen || !pen.out.length) return;
    const p = pen.out;
    pen.out = [];
    this.send([{ t: 's', k: pen.k, c: pen.c, w: pen.w, p }]);
    pen.tail = pen.last.slice();
  }

  send(ops) {
    if (!this.canDraw) return;
    this.handlers.draw(ops);
  }

  // Your stroke since its last batch went out, on the top canvas.
  drawLive() {
    const ctx = this.live.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.live.width, this.live.height);
    const pen = this.pen;
    if (!pen) return;
    const dpr = this.dpr ?? 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint(ctx, [{ c: pen.c, w: pen.w, p: pen.tail }], this.scale ?? 1);
  }

  // ---------- setup ----------

  showPiles() {}

  buildPanels(game) {
    for (const p of this.panels) p.el.remove();
    this.panels = game.state.players.map((p, i) => {
      const el = div('seat-panel', this.panelLayer);
      el.style.setProperty('--c', colorOf(i));
      const head = div('seat-head', el);
      return { el, head, html: '' };
    });
  }

  attach(game) {
    this.chatLines = [];
    this.inkKey = this.feedKey = this.wordKey = '';
    this.turnSeen = 0;
    this.setKeyboardMode(true);
    super.attach(game);
  }

  detach() {
    this.pen = null;
    this.queued = null;
    this.choices = this.pickFn = null;
    this.inkKey = this.feedKey = this.wordKey = '';
    super.detach();
    for (const e of [this.wordEl, this.paperEl, this.toolsEl, this.sideEl, this.clockEl]) e.classList.add('hidden');
    this.input.blur();
    document.body.classList.remove('dd-typing');
    this.setKeyboardMode(false);
  }

  // ---------- geometry ----------

  // Opponents' bars across the top, then your bar, then the word over the canvas. On
  // wide screens the guesses run down a column beside the canvas; on tall ones they sit
  // under it, with the box to type in (or the pens) between.
  fit() {
    const { w, h } = this.size;
    const ins = this.inset;
    const portrait = ins.portrait;
    const n = this.game?.state.players.length ?? 4;
    const k = n - 1;
    const small = w < 700 || h < 540;
    const pad = small ? 8 : 14;
    const gap = small ? 8 : 12;
    const inner = small ? 6 : 10;
    const head = small ? 30 : 36;
    const bar = head;

    const x0 = pad;
    const W = w - 2 * pad;
    // Phones: two bars a row, or three once there are more than four opponents, so the
    // canvas keeps its room.
    const cols = Math.max(1, portrait ? (k > 4 ? 3 : Math.min(k, 2)) : k > 4 ? Math.ceil(k / 2) : k);
    const colW = Math.min((W - (cols - 1) * gap) / cols, portrait ? Infinity : BAR_MAX);
    const top = ins.top + 6;
    const bars = [];
    for (let i = 0; i < k; i++) {
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, k - row * cols);
      const rowX = x0 + (W - (inRow * colW + (inRow - 1) * gap)) / 2;
      bars.push({ x: rowX + (i % cols) * (colW + gap), y: top + row * (bar + gap), w: colW, h: bar });
    }
    const oppBottom = k ? top + Math.ceil(k / cols) * (bar + gap) - gap : top - gap;
    const bottom = h - (portrait ? ins.bottom + 6 : pad);
    const meY = oppBottom + gap;
    const wordH = small ? 34 : 42;
    // The pens: twelve colours, then three sizes, undo and clear. Side by side when there's
    // room on a wide screen; otherwise the colours get their own row (or two).
    const btn = small ? 28 : 32;
    const colorsW = small ? 12 * 27 : 12 * 31;
    const pensW = small ? 5 * 33 : 5 * 37;
    const chatOn = !!this.me?.isHuman && !!this.handlers?.chatOn?.();
    const formH = small ? 40 : 44;
    const areaTop = meY + head + gap;
    const band = this.typingBand();
    if (this.geo && !!band !== !!this.geo.typing) this.glide();

    let paper;
    let side;
    let tools;
    let me;
    let clockBox = null;
    let typingWord = null;
    const wide = !band && !portrait && w >= 760;
    const rowsFor = (width) => (!portrait && colorsW + 12 + pensW <= width ? 1 : Math.ceil(colorsW / Math.max(1, width)) + 1);
    const toolsH = (rows) => rows * btn + (rows - 1) * 5 + 8;
    if (band) {
      ({ paper, side, clockBox, word: typingWord } = this.fitTyping(band, x0, W, gap, wordH, formH));
      tools = { x: x0, y: side.y, w: W, h: 0 };
      me = { x: x0, y: meY, w: W, h: head };
    } else if (wide) {
      const sideW = clamp(W * 0.28, 220, 320);
      const areaW = W - sideW - gap;
      const room = bottom - areaTop - wordH - gap - toolsH(rowsFor(areaW)) - gap;
      const pw = Math.max(160, Math.min(areaW, (room * WIDTH) / HEIGHT));
      const ph = (pw * HEIGHT) / WIDTH;
      const total = pw + gap + sideW;
      const px = x0 + (W - total) / 2;
      paper = { x: px, y: areaTop + wordH + gap, w: pw, h: ph };
      tools = { x: px, y: paper.y + ph + gap, w: pw, h: toolsH(rowsFor(pw)) };
      side = { x: px + pw + gap, y: areaTop, w: sideW, h: Math.max(160, tools.y + tools.h - areaTop) };
      me = { x: px, y: meY, w: total, h: head };
    } else {
      // Under the canvas: the status line (on tall screens it sits here, in a band of its
      // own), then the pens or your box, then a few lines of guesses.
      const feedMin = small ? 64 : 110;
      const band = portrait ? Math.max(gap, ins.bottom) : gap;
      const end = h - pad;
      // Online the box is there for the drawer too (for chat), under the pens.
      const below = chatOn ? toolsH(rowsFor(W)) + gap + formH + gap + (small ? 44 : feedMin) : Math.max(formH, toolsH(rowsFor(W))) + gap + feedMin;
      const room = end - areaTop - wordH - gap - band - below;
      const pw = Math.max(160, Math.min(W, (room * WIDTH) / HEIGHT));
      const ph = (pw * HEIGHT) / WIDTH;
      const px = x0 + (W - pw) / 2;
      paper = { x: px, y: areaTop + wordH + gap, w: pw, h: ph };
      const sy = paper.y + ph + band;
      tools = { x: x0, y: sy, w: W, h: toolsH(rowsFor(W)) };
      side = { x: x0, y: sy, w: W, h: Math.max(feedMin + formH, end - sy) };
      me = { x: x0, y: meY, w: W, h: head };
    }
    const word = typingWord ?? { x: paper.x, y: areaTop, w: paper.w, h: wordH };
    // The HUD puts the status line just above `hand`: on tall screens, between the canvas
    // and the guesses (hidden while you type).
    const handTop = band ? band.y1 : wide ? bottom : side.y;
    const hand = { x0, x1: x0 + W, top: handTop, h: h - handTop, cw: 0, visible: h - handTop };
    const spot = { x: w / 2, y: h / 2, w: 0 };
    this.geo = { portrait, wide, typing: !!band, head, bar, side: 0, lead: head, inner, panels: [me, ...bars], hand, paper, tools, sideBox: side, word, clock: clockBox, dock: band ? h - band.y1 : h - me.y, deck: spot, discard: spot, formH };
    document.body.classList.toggle('dd-typing', !!band);
    this.layoutKey = `doodle:${portrait ? 'tall' : 'wide'}:${n}`;
    this.root.style.setProperty('--head', `${head}px`);
    this.root.style.setProperty('--inner', `${inner}px`);
    this.root.style.setProperty('--side', '0px');
    this.root.classList.toggle('small', small);
    this.root.classList.toggle('dd-wide', wide);
    this.root.classList.toggle('dd-pen-rows', rowsFor(tools.w) > 1);
    this.root.classList.toggle('dd-typing', !!band);
    this.root.classList.remove('bars');
    this.sizeCanvas();
  }

  // The canvases' pixels match the screen's.
  sizeCanvas() {
    // The base constructor lays out before this one has made the canvases.
    if (!this.canvas) return;
    const g = this.geo.paper;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const cw = Math.round(g.w * dpr);
    const ch = Math.round(g.h * dpr);
    this.dpr = dpr;
    this.scale = g.w / WIDTH;
    for (const c of [this.canvas, this.live]) {
      if (c.width !== cw || c.height !== ch) {
        c.width = cw;
        c.height = ch;
        this.inkKey = '';
      }
    }
  }

  // ---------- layout ----------

  layout() {
    const game = this.game;
    if (!this.paperEl) return;
    for (const e of [this.wordEl, this.paperEl, this.sideEl]) e.classList.toggle('hidden', !game);
    if (!game) {
      this.toolsEl.classList.add('hidden');
      return;
    }
    const { state } = game;
    if (state.turn !== this.turnSeen) {
      this.turnSeen = state.turn;
      this.queued = null;
      this.input.value = '';
      this.gotSeen = false;
    }
    if (!this.canDraw && this.pen) this.penUp();
    // Got it, or the turn's over: the table goes back to normal.
    if (this.geo?.typing && !this.canType) this.refit();
    state.players.forEach((p, i) => this.layoutPanel(p, i, this.zoneIndex(i)));
    this.layoutWord(state);
    this.layoutPaper(state);
    this.layoutTools();
    this.layoutSide(state);
    this.layoutClock();
    this.root.classList.toggle('my-turn', this.canDraw || this.canGuess || !!this.pickFn);
    if (this.me?.guessed && !this.gotSeen) {
      this.gotSeen = true;
      this.handlers.got();
    }
  }

  layoutPanel(p, i, zi) {
    const r = this.geo.panels[zi];
    const panel = this.panels[i];
    const { state } = this.game;
    setBox(panel.el, r);
    panel.el.classList.toggle('dd-off', !!this.geo.typing);
    const mine = zi === 0;
    panel.el.classList.toggle('me', mine);
    panel.el.classList.toggle('active', state.drawer === p.id && (state.phase === 'draw' || state.phase === 'pick'));
    panel.el.classList.toggle('winner', state.phase === 'over' && state.winners.includes(p));
    panel.el.classList.toggle('compact', r.w < 220);
    panel.el.classList.toggle('wbar', !mine);
    const you = mine && p.isHuman && p.name.trim().toLowerCase() !== 'you' ? '<span class="you">You</span>' : '';
    const tag = p.tag ? `<span class="tag">${p.tag}</span>` : '';
    const initial = [...p.name.trim()][0]?.toUpperCase() ?? '?';
    const live = state.phase === 'draw' || state.phase === 'pick';
    const reveal = state.phase === 'reveal';
    // Narrow bars (three to a row on phones) get the marks without their words.
    const tight = r.w < 150;
    const doing = state.phase === 'pick' ? 'Picking' : 'Drawing';
    const how = state.drawer === p.id && live ? `<span class="chip pen" title="${doing}">✏️${tight ? '' : ` ${doing}`}</span>`
      : p.guessed && (live || reveal) ? `<span class="chip got" title="Got it">✓${tight ? '' : ' Got it'}</span>` : '';
    const gained = reveal && p.gained ? `<span class="chip plus">+${p.gained}</span>` : '';
    const clockChip = mine ? '<span class="chip wclock"></span>' : '';
    const score = `<span class="chip score" title="Points">★ ${p.score}</span>`;
    const html = `<span class="avatar">${esc(initial)}</span><span class="seat-name">${tag}${esc(p.name)}</span><span class="mic"></span>${you}<span class="chips">${how}${gained}${clockChip}${score}</span>`;
    if (html !== panel.html) {
      panel.head.innerHTML = html;
      panel.html = html;
      panel.clockEl = panel.head.querySelector('.wclock');
    }
  }

  // The word for the drawer and anyone who's got it; blanks for the rest.
  layoutWord(state) {
    setBox(this.wordEl, this.geo.word);
    const { word, open } = wordFor(state, this.seat);
    const live = state.phase === 'draw';
    let html = '';
    if (word && (live || state.phase === 'reveal')) {
      const letters = [...word].filter((c) => c !== ' ').length;
      const shown = open ? esc(word.toUpperCase()) : [...word].map((c) => (c === ' ' ? '<i class="gap"></i>' : c === '_' ? '<i></i>' : `<i class="l">${esc(c.toUpperCase())}</i>`)).join('');
      html = `<span class="dd-letters${open ? ' open' : ''}">${shown}</span><span class="dd-count">${letters}</span>`;
    } else if (state.phase === 'pick') {
      html = `<span class="muted">${state.drawer === this.seat && this.me?.isHuman ? 'Your turn to draw: pick a word' : 'A new word is on its way…'}</span>`;
    }
    if (html !== this.wordKey) {
      this.wordKey = html;
      this.wordEl.innerHTML = html;
    }
  }

  layoutPaper(state) {
    setBox(this.paperEl, this.geo.paper);
    this.paperEl.classList.toggle('pen', this.canDraw);
    const { ink } = state;
    const key = `${state.turn}:${ink.strokes.length}:${ink.points}:${this.canvas.width}`;
    if (key !== this.inkKey) {
      this.inkKey = key;
      const ctx = this.canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        paint(ctx, ink.strokes, this.scale);
      }
    }
    this.layoutOver(state);
  }

  // Over the canvas: the words to pick from, who's picking, or the word at the end.
  layoutOver(state) {
    let html = '';
    let key = '';
    if (state.phase === 'pick' && this.pickFn && this.choices?.length) {
      key = `pick:${this.choices.join(',')}`;
      html = `<div class="dd-pick"><b>Pick a word to draw</b><div class="dd-choices">${this.choices.map((w, i) => `<button type="button" class="primary" data-i="${i}">${esc(w)}</button>`).join('')}</div></div>`;
    } else if (state.phase === 'pick') {
      const d = state.players[state.drawer];
      key = `wait:${state.turn}`;
      html = `<div class="dd-pick"><b>${d && state.drawer !== this.seat ? `${esc(d.name)} is picking a word…` : 'Picking a word…'}</b></div>`;
    } else if (state.phase === 'reveal' && state.word) {
      key = `reveal:${state.turn}`;
      const got = state.got.length;
      html = `<div class="dd-reveal"><span class="muted">The word was</span><b>${esc(state.word.toUpperCase())}</b><span class="muted">${got ? `${got} got it` : 'Nobody got it'}</span></div>`;
    }
    if (key === this.overKey) return;
    this.overKey = key;
    this.overEl.innerHTML = html;
    this.overEl.classList.toggle('hidden', !html);
    for (const b of this.overEl.querySelectorAll('button[data-i]')) b.addEventListener('click', () => this.pickFn?.(Number(b.dataset.i)));
  }

  layoutTools() {
    if (!this.geo) return;
    const on = !!this.game && this.canDraw && !this.geo.typing;
    this.toolsEl.classList.toggle('hidden', !on);
    if (!on) return;
    const g = this.geo.tools;
    setBox(this.toolsEl, g);
    this.swatches.forEach((b, i) => b.classList.toggle('on', i === this.color));
    this.sizeBtns.forEach((b, i) => b.classList.toggle('on', i === this.penSize));
  }

  // The guesses so far (and online, the room's chat), newest at the bottom, and your box:
  // for guesses, and online for chat too, so it's there all game long.
  layoutSide(state) {
    const g = { ...this.geo.sideBox };
    // On tall screens the pens take the top of the space under the canvas.
    if (!this.geo.wide && !this.geo.typing && this.canDraw) {
      const t = this.geo.tools.h + 8;
      g.y += t;
      g.h -= t;
    }
    setBox(this.sideEl, g);
    const chat = !!this.me?.isHuman && !!this.handlers.chatOn();
    const showForm = chat || (!!this.me?.isHuman && state.drawer !== this.seat && (state.phase === 'draw' || state.phase === 'pick'));
    this.formEl.classList.toggle('hidden', !showForm);
    const can = this.canType;
    const guessing = this.canGuess;
    this.input.disabled = !can;
    const go = this.formEl.querySelector('button');
    go.disabled = !can;
    go.textContent = guessing || !chat ? 'Guess' : 'Send';
    this.input.placeholder = guessing ? 'Type your guess'
      : !chat ? (this.me?.guessed ? 'You got it!' : 'Get ready…')
      : this.me?.guessed && state.phase === 'draw' ? 'You got it! Chat here'
      : 'Chat with the room';
    const feed = state.feed.filter((f) => f.kind !== 'close' || f.to === this.seat);
    const key = `${feed.map((f) => f.no).join(',')}:${this.chatLines.length}:${this.chatLines.at(-1)?.at ?? 0}:${Math.round(g.h)}`;
    if (key === this.feedKey) return;
    this.feedKey = key;
    const mine = (id) => id === this.seat && !!state.players[id]?.isHuman;
    const nameOf = (id, plain = false) => {
      const p = state.players[id];
      if (!p) return '';
      const name = esc(mine(id) ? 'You' : p.name);
      return plain ? name : `<b style="color: ${colorOf(id)}">${name}</b>`;
    };
    const line = (f) => {
      if (f.kind === 'miss') return `<p>${nameOf(f.by)} ${esc(f.text)}</p>`;
      if (f.kind === 'close') return `<p class="close">${esc(f.text)}</p>`;
      if (f.kind === 'got') return `<p class="got">${nameOf(f.by, true)} guessed it!${f.points ? ` +${f.points}` : ''}</p>`;
      if (f.kind === 'drawing') return `<p class="info">${mine(f.by) ? 'You’re drawing' : `${nameOf(f.by, true)} is drawing`}</p>`;
      return `<p class="info">${esc(f.text)}</p>`;
    };
    // A chat line shows as 💬 and the name in the seat's colour (yours as You).
    const said = (c) => {
      const id = c.seat ?? -1;
      const who = id >= 0 && state.players[id] ? nameOf(id) : `<b>${esc(c.name)}</b>`;
      return `<p class="chat">💬 ${c.mine ? '<b>You</b>' : who} ${esc(c.text)}</p>`;
    };
    const first = feed.length ? feed[0].no : Infinity;
    const html = this.chatLines.filter((c) => c.after < first).map(said);
    for (const f of feed) {
      html.push(line(f));
      for (const c of this.chatLines) if (c.after === f.no) html.push(said(c));
    }
    this.feedEl.innerHTML = html.join('');
    this.feedEl.scrollTop = this.feedEl.scrollHeight;
  }

  // The time left, in your bar; it turns red near the end.
  layoutClock() {
    const { state } = this.game;
    const live = (state.phase === 'draw' || state.phase === 'pick') && state.endsAt;
    const left = live ? Math.max(0, state.endsAt - Date.now()) : 0;
    const text = live ? `⏱ ${clock(left)}` : '';
    const typing = !!this.geo?.clock;
    if (typing) setBox(this.clockEl, this.geo.clock);
    for (const el of [this.panels[this.seat]?.clockEl, this.clockEl]) {
      if (!el) continue;
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('low', live && left <= 15_000);
    }
    const mine = this.panels[this.seat]?.clockEl;
    mine?.classList.toggle('hidden', !live);
    // The clock beside the word fades in and out with typing.
    this.clockEl.classList.toggle('hidden', !live || (!typing && !this.clockEl.style.left));
    this.clockEl.classList.toggle('dd-off', !typing);
  }
}

