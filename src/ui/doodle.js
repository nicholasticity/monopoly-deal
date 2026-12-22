// The human side of Doodle: the table view does the drawing, the word pick and the
// typing (doodle-view.js), and this hands the pick and each guess to the engine when
// it asks. Also the status line, the turn counter in the top bar, the scores and the
// game-over dialog, shared by solo and online play.
import { AVATARS } from '../render/view.js';
import { maskWord } from '../doodle/rules.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nameList = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

// What `seat` may see of the word: the word itself (the drawer, someone who's guessed
// it, or once the turn's over), else the blanks with any letters given away.
export function wordFor(state, seat) {
  const me = state.players[seat];
  const open = state.phase === 'reveal' || state.phase === 'over' || state.drawer === seat || !!me?.guessed;
  if (open && state.word) return { word: state.word, open: true };
  const mask = state.mask ?? (state.word ? maskWord(state.word, state.revealed ?? []) : null);
  return { word: mask, open: false };
}

export class DoodleHuman {
  constructor(hud, view) {
    this.hud = hud;
    this.view = view;
    this.pending = null;
    this.picking = null;
  }

  // People draw from the table; any word will do.
  get needsDoodle() {
    return false;
  }

  // The drawer picks a word on the table; resolves its index.
  chooseWord(game, me, choices) {
    return new Promise((resolve) => {
      this.picking = resolve;
      this.view.offerWords(choices, (i) => this.pick(i));
    });
  }

  pick(i) {
    const resolve = this.picking;
    this.picking = null;
    this.view.offerWords(null);
    resolve?.(i);
  }

  stopWord() {
    this.pick(null);
  }

  // Waits for the next guess from the view (or takes one typed while it waited).
  chooseAnswer() {
    return new Promise((resolve) => {
      this.pending = resolve;
      const queued = this.view.takeQueued();
      if (queued) this.submit(queued);
    });
  }

  // From the view: a guess. False if no guess is wanted right now.
  submit(text) {
    const resolve = this.pending;
    if (!resolve) return false;
    this.pending = null;
    resolve(text);
    return true;
  }

  stopAnswer() {
    this.cancel();
  }

  cancel() {
    const resolve = this.pending;
    this.pending = null;
    resolve?.(null);
    if (this.picking) this.pick(null);
  }

  onCardClick() {}

  endTurn() {}
}

// The top bar's button: which turn this is.
export const gameInfo = (state) => (state.turn ? `Turn ${state.turn}/${state.turns}` : '');

// Everyone's points, best first, and each word so far with who drew it and who got it.
export function scoreTable(state, seat = -1) {
  const wrap = el('div', 'wscores');
  const players = [...state.players].sort((a, b) => b.score - a.score || a.id - b.id);
  const best = Math.max(...players.map((p) => p.score));
  const rows = players
    .map((p) => `<tr class="${p.id === seat ? 'me' : ''}${state.phase === 'over' && p.score === best ? ' won' : ''}"><td><span class="dot" style="--c: ${AVATARS[p.id % AVATARS.length]}"></span>${esc(p.name)}</td><td class="num">${p.score}</td></tr>`)
    .join('');
  wrap.innerHTML = `<table class="wtable"><thead><tr><th>Player</th><th class="num">Points</th></tr></thead><tbody>${rows}</tbody></table>`;
  if (state.history.length) {
    const list = state.history
      .map((h, i) => {
        const d = state.players[h.drawer];
        const got = h.got.length;
        return `<li><span class="n">${i + 1}</span><b class="${got ? '' : 'missed'}">${esc(h.word.toUpperCase())}</b><span class="muted">${d.id === seat ? 'you drew' : `${esc(d.name)} drew`} · ${got ? `${got} got it` : 'nobody got it'}</span></li>`;
      })
      .join('');
    wrap.appendChild(el('ol', 'wwords', list));
  }
  return wrap;
}

// For the game-over dialog: did `seat` win, the headline, and the scores.
export function gameResult(state, seat = -1) {
  const winners = state.winners;
  const won = winners.some((p) => p.id === seat);
  const others = winners.filter((p) => p.id !== seat).map((p) => esc(p.name));
  const best = winners[0]?.score ?? 0;
  let title;
  let text;
  if (!best) {
    title = 'Nobody scored';
    text = 'Not one drawing was guessed.';
  } else if (winners.length === 1) {
    title = won ? 'You win!' : `${others[0]} wins`;
    text = `${won ? 'You' : others[0]} finished with ${plural(best, 'point')}.`;
  } else {
    title = won ? 'A shared win!' : 'A shared win';
    text = `${nameList(won ? ['You', ...others] : others)} each finished with ${plural(best, 'point')}.`;
  }
  return { won, title, text, extra: scoreTable(state, seat) };
}

// The status line: what's happening, from `seat`'s point of view. Returns { text, mine }.
export function doodleStatus(state, seat) {
  const name = (p) => (p.id === seat && p.isHuman ? 'You' : `<b>${esc(p.name)}</b>`);
  const me = state.players[seat];
  const drawer = state.drawer == null ? null : state.players[state.drawer];
  const mine = !!me?.isHuman && state.drawer === seat;
  switch (state.phase) {
    case 'over': {
      const best = state.winners[0]?.score ?? 0;
      if (!best) return { text: 'Nobody guessed a drawing', mine: false };
      const names = state.winners.map(name);
      return { text: `${nameList(names)} ${names.length > 1 ? 'shared the win' : 'won'} with ${plural(best, 'point')}`, mine: false };
    }
    case 'pick':
      return mine ? { text: '<b>Your turn to draw</b> · pick a word', mine: true } : { text: `${name(drawer)} is picking a word…`, mine: false };
    case 'draw': {
      if (mine) return { text: `<b>Draw <span class="dword">${esc(state.word ?? '')}</span></b> · no letters or numbers`, mine: true };
      if (me?.isHuman && me.guessed) return { text: `You got it! · waiting for the others`, mine: false };
      if (me?.isHuman) return { text: `<b>Guess what ${name(drawer)} is drawing</b>`, mine: true };
      return { text: `${name(drawer)} is drawing · ${plural(state.got.length, 'player')} got it`, mine: false };
    }
    case 'reveal': {
      const word = `<b>${esc((state.word ?? '').toUpperCase())}</b>`;
      const got = state.got.length;
      return { text: `The word was ${word} · ${got ? `${plural(got, 'player')} got it` : 'nobody got it'}`, mine: false };
    }
    default:
      return { text: 'Getting the pens out…', mine: false };
  }
}

// The view says what's going on; just the chime.
export const turnToast = () => null;
