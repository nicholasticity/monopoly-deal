// The human side of Literature: ask an opponent for one card, or claim a half-suit
// by naming which teammate holds each card. The table shows the scoreboard and the
// questions; this file is the prompts, the status line and the result.
import { suitLook, rankText, restyle } from '../render/deck-style.js';
import { HALVES, halfByKey, halfOf, legalAsks, TEAM_NAMES } from '../literature/rules.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

export class LiteratureHuman {
  constructor(hud, view) {
    this.hud = hud;
    this.view = view;
    this.pending = null;
    this.closeModal = null;
    this.view.handlers.seat = (i) => this.onSeat(i);
    this.view.handlers.ask = (key) => this.onAsk(key);
    this.view.handlers.claim = () => this.onClaim();
  }

  chooseLiterature(game, me) {
    if (game.state.phase === 'forced' && halfByKey[game.state.forced]) return this.claimHalf(game, me, game.state.forced);
    return new Promise((resolve) => {
      this.pending = { game, me, resolve };
      this.view.setPicking('ask');
    });
  }

  chooseSeat(game, me, ids) {
    const names = ids.map((id) => game.state.players[id]);
    return new Promise((resolve) => {
      const body = el('div', 'seat-pick');
      body.appendChild(el('p', null, game.state.forced ? 'Who on the other team must claim the rest?' : 'Who on your team takes the turn?'));
      const row = el('div', 'claim-row');
      for (const p of names) {
        const b = el('button', 'primary', esc(p.id === me.id ? 'You' : p.name));
        b.addEventListener('click', () => {
          close();
          resolve(p.id);
        });
        row.appendChild(b);
      }
      body.appendChild(row);
      const { close } = this.hud.modal({ title: 'Choose a player', body, cancelable: false });
      this.closeModal = close;
    });
  }

  onSeat(i) {
    const p = this.pending;
    if (!p || this.view.picking !== 'ask') return;
    const who = p.game.state.players[i];
    if (!who || who.id === p.me.id) return;
    if (who.team === p.me.team) return this.hud.toast('You ask the other team, never your own.', 'warn');
    if (!who.hand.length) return this.hud.toast(`${who.name} has no cards left.`, 'warn');
    this.view.target = i;
    this.view.layout();
  }

  onAsk(key) {
    const p = this.pending;
    if (!p || this.view.target == null) return this.hud.toast('Tap an opponent first.', 'warn');
    const dash = key.indexOf('-');
    const suit = key.slice(0, dash);
    const rank = Number(key.slice(dash + 1));
    this.finish({ type: 'ask', target: this.view.target, suit, rank });
  }

  onClaim() {
    const p = this.pending;
    if (!p) return;
    this.claimHalf(p.game, p.me, null).then((move) => {
      if (move && this.pending === p) this.finish(move);
    });
  }

  // `only` is a half-suit key when the claim is forced; otherwise the player picks one.
  claimHalf(game, me, only) {
    const state = game.state;
    const open = HALVES.filter((h) => !state.books.some((b) => b.key === h.key));
    const halves = only ? open.filter((h) => h.key === only) : open;
    return new Promise((resolve) => {
      if (!halves.length) return resolve(null);
      let half = halves.slice().sort((a, b) => me.hand.filter((c) => halfOf(c) === b.key).length - me.hand.filter((c) => halfOf(c) === a.key).length)[0];
      const mates = state.players.filter((p) => p.team === me.team);
      const holders = {};
      const fill = () => {
        for (const key of half.cards) {
          if (holders[key] == null || !mates.some((p) => p.id === holders[key])) holders[key] = me.hand.some((c) => c.key === key) ? me.id : mates.find((p) => p.id !== me.id)?.id ?? me.id;
        }
      };
      fill();
      const body = el('div', 'claim');
      body.appendChild(el('p', 'muted small', 'Name the teammate who holds each card. The right seats score the half-suit. The right team in the wrong seats sets it aside. A card on the other team gives it to them.'));
      const picks = el('div', 'lit-halves');
      const grid = el('div', 'claim-grid');
      const drawHalves = () => {
        picks.innerHTML = '';
        if (halves.length > 1) {
          for (const h of halves) {
            const b = el('button', `ghost small${h === half ? ' on' : ''}`, esc(halfLabel(h)));
            b.addEventListener('click', () => {
              half = h;
              fill();
              drawHalves();
              drawGrid();
            });
            picks.appendChild(b);
          }
        }
      };
      const drawGrid = () => {
        grid.innerHTML = '';
        for (const key of half.cards) {
          const row = el('div', 'claim-row');
          const dash = key.indexOf('-');
          const suit = key.slice(0, dash);
          const rank = Number(key.slice(dash + 1));
          const mine = me.hand.some((c) => c.key === key);
          row.appendChild(el('span', `cardish${mine ? ' mine' : ''}`, `<b>${rankText(rank)}</b><span class="suit ${suit}">${suitLook(suit).symbol}&#xFE0E;</span>`));
          for (const mate of mates) {
            const b = el('button', `ghost small who${holders[key] === mate.id ? ' on' : ''}`, esc(mate.id === me.id ? 'You' : mate.name));
            b.addEventListener('click', () => {
              holders[key] = mate.id;
              drawGrid();
            });
            row.appendChild(b);
          }
          grid.appendChild(row);
        }
      };
      drawHalves();
      drawGrid();
      body.append(picks, grid);
      const actions = el('div', 'claim-actions');
      if (!only) {
        const cancel = el('button', 'ghost', 'Cancel');
        cancel.addEventListener('click', () => this.closeModal?.());
        actions.appendChild(cancel);
      }
      const go = el('button', 'primary big', 'Claim');
      actions.appendChild(go);
      body.appendChild(actions);
      const { close } = this.hud.modal({ title: only ? `Claim ${halfLabel(half)}` : 'Claim a half-suit', body, cancelable: !only, wide: true });
      this.closeModal = () => {
        close();
        resolve(null);
      };
      go.addEventListener('click', () => {
        const named = {};
        for (const key of half.cards) named[key] = holders[key];
        this.closeModal = null;
        close();
        resolve({ type: 'claim', half: half.key, holders: named });
      });
      if (!only) this.hud.cancelTop = () => this.closeModal?.();
    });
  }

  finish(value) {
    const p = this.pending;
    this.pending = null;
    this.view.setPicking(false);
    p.resolve(value);
  }

  cancel() {
    this.pending = null;
    this.view.setPicking(false);
    this.closeModal?.();
    this.closeModal = null;
  }

  endTurn() {}
}

export function halfLabel(half) {
  const spec = typeof half === 'string' ? halfByKey[half] : half;
  const band = spec.band === 'low' ? 'Low' : 'High';
  return `${band} ${suitLook(spec.suit).name}`;
}

export function gameInfo(state) {
  if (!state.scores) return '';
  return `<span title="Half-suits scored">${TEAM_NAMES[0]} ${state.scores[0]} · ${TEAM_NAMES[1]} ${state.scores[1]}</span>`;
}

export function literatureStatus(state, seat) {
  const name = (i) => (i === seat ? 'You' : `<b>${esc(state.players[i]?.name ?? '')}</b>`);
  const mine = state.current === seat && !!state.players[seat]?.isHuman;
  if (state.phase === 'over') {
    const best = Math.max(...(state.scores ?? [0]));
    const teams = (state.scores ?? []).map((s, i) => (s === best ? TEAM_NAMES[i] : null)).filter(Boolean);
    return { text: teams.length > 1 ? `${teams.join(' and ')} tie` : `${teams[0] ?? ''} wins`, mine: false };
  }
  if (state.phase === 'forced') return { text: mine ? '<b>Claim</b> the remaining half-suits' : `${name(state.current)} is claiming the rest…`, mine };
  if (state.phase === 'seat') return { text: mine ? '<b>Choose</b> who takes the turn' : `${name(state.current)} is choosing who goes next…`, mine };
  if (state.phase === 'claim') return { text: 'A half-suit is claimed', mine: false };
  if (state.phase === 'ask') {
    const asks = mine ? legalAsks(state.players[seat], state.players) : [];
    return { text: mine ? (asks.length ? '<b>Your turn</b> · tap an opponent, then a card — or claim' : '<b>Your turn</b> · claim a half-suit') : `${name(state.current)} is asking…`, mine };
  }
  return { text: 'Dealing…', mine: false };
}

export function gameResult(state, seat = -1) {
  const me = state.players[seat];
  const best = Math.max(...state.scores);
  const won = me && state.scores[me.team] === best;
  const teams = state.scores.map((s, i) => (s === best ? TEAM_NAMES[i] : null)).filter(Boolean);
  const score = `${TEAM_NAMES[0]} ${state.scores[0]}, ${TEAM_NAMES[1]} ${state.scores[1]}`;
  const tie = teams.length > 1;
  return {
    won,
    title: tie ? (won ? 'A shared win!' : 'A tie') : won ? 'Your team wins!' : `${teams[0]} wins`,
    text: tie ? `Each team took the same number of half-suits. ${score}.` : `${score}.`,
    extra: scoreboard(state, seat),
  };
}

export function scoreboard(state, seat = -1) {
  const body = el('div', 'lit-final');
  const me = state.players[seat];
  for (const team of [0, 1]) {
    const block = el('div', `lit-team${me?.team === team ? ' me' : ''}`);
    block.appendChild(el('h3', null, `${TEAM_NAMES[team]} · ${state.scores[team]}`));
    const books = el('div', 'lit-books');
    for (const half of HALVES) {
      const book = state.books.find((b) => b.key === half.key);
      const cls = !book ? '' : book.winner === team ? 'won' : book.winner == null ? 'dead' : 'lost';
      books.appendChild(el('span', `lit-book ${cls}`, esc(halfLabel(half))));
    }
    block.appendChild(books);
    body.appendChild(block);
  }
  return body;
}

// One question, in the deck on this screen: "Ada asks Bo for the Q♥ — no".
export function questionLine(state, q, seat) {
  const who = (id) => (id === seat && state.players[id]?.isHuman ? 'You' : state.players[id]?.name ?? '');
  const asked = q.target === seat && state.players[seat]?.isHuman ? 'you' : who(q.target);
  const mark = q.rank > 10 ? 'JQKA'[q.rank - 11] : String(q.rank);
  const verb = q.asker === seat && state.players[seat]?.isHuman ? 'ask' : 'asks';
  return restyle(`${who(q.asker)} ${verb} ${asked} for the ${mark}${symbol(q.suit)} — ${q.hit ? 'yes' : 'no'}`);
}

function symbol(suit) {
  return { spades: '♠', hearts: '♥', clubs: '♣', diamonds: '♦' }[suit] ?? '';
}

export const turnToast = (what) => (what === 'forced' ? 'Claim the remaining half-suits' : what === 'seat' ? 'Choose who goes next' : what === 'lit' ? 'Your turn to ask' : null);
