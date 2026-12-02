// The human side of Bluff: pick 1–4 cards and play them as the rank now due, or
// call bluff on someone else's play. Also the status line and the result.
import { rankName } from '../render/deck-style.js';
import { rankPlural, takePlay } from '../bluff/rules.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const PLURAL = { Ace: 'Aces', Jack: 'Jacks', Queen: 'Queens', King: 'Kings', Elf: 'Elves', Wizard: 'Wizards', Dragon: 'Dragons', Phoenix: 'Phoenixes' };
export const calledRank = (rank) => PLURAL[rankName(rank)] ?? `${rankName(rank)}s`;

export class BluffHuman {
  constructor(hud, view) {
    this.hud = hud;
    this.view = view;
    this.pending = null;
    this.view.handlers.play = () => this.play();
    this.view.handlers.doubt = (call) => this.doubt(call);
  }

  layCards(game, me) {
    return new Promise((resolve) => {
      this.pending = { kind: 'lay', game, me, resolve };
      this.view.setPicking('lay');
    });
  }

  callBluff(game, me) {
    return new Promise((resolve) => {
      this.pending = { kind: 'doubt', game, me, resolve };
      this.view.setPicking('doubt');
    });
  }

  onCardClick(card, zone) {
    const p = this.pending;
    if (!p || p.kind !== 'lay' || zone.zone !== 'hand' || zone.playerId !== p.me.id) return;
    this.view.toggle(card.id);
  }

  // The Play button.
  play() {
    const p = this.pending;
    if (!p || p.kind !== 'lay') return;
    const ids = [...this.view.picked];
    if (!takePlay(p.me.hand, ids)) return this.hud.toast('Lay 1 to 4 cards from your hand.', 'warn');
    this.finish({ cards: ids });
  }

  doubt(call) {
    if (this.pending?.kind === 'doubt') this.finish(call);
  }

  finish(value) {
    const p = this.pending;
    this.pending = null;
    this.view.setPicking(false);
    p.resolve(value);
  }

  cancel() {
    if (!this.pending) return;
    this.pending = null;
    this.view.setPicking(false);
  }

  endTurn() {}
}

export function gameInfo(state) {
  if (state.phase === 'setup' || state.phase === 'over') return '';
  return `<span title="The rank players must call">${calledRank(state.rank)}</span>`;
}

export function bluffStatus(state, seat) {
  const name = (i) => (i === seat ? 'You' : `<b>${esc(state.players[i]?.name ?? '')}</b>`);
  const call = calledRank(state.rank);
  const actor = state.actor;
  if (state.phase === 'over') return { text: `${name(state.winner?.id ?? state.winners[0]?.id)} won`, mine: false };
  if (state.phase === 'reveal') {
    const who = name(actor);
    if (state.caller == null) return { text: `${who} played ${state.lastPlay?.cards.length ?? ''} as ${call}`, mine: false };
    return { text: state.truthful ? `${who} told the truth` : `Bluff — ${who} ${actor === seat ? 'pick up' : 'picks up'} the pile`, mine: false };
  }
  if (state.phase === 'call') {
    const mine = state.current === seat && !!state.players[seat]?.isHuman;
    const n = state.lastPlay?.cards.length ?? 0;
    const laid = `${n} ${n === 1 ? 'card' : 'cards'} called ${call}`;
    return { text: mine ? `<b>Call bluff?</b> ${name(actor)} played ${laid}` : `${name(state.current)} may call bluff on ${laid}`, mine };
  }
  if (state.phase === 'play') {
    const mine = state.current === seat && !!state.players[seat]?.isHuman;
    return { text: mine ? `<b>Your turn</b> · lay 1–4 cards as <b>${call}</b>` : `${name(state.current)} is laying ${call}…`, mine };
  }
  return { text: 'Dealing…', mine: false };
}

export function gameResult(state, seat = -1) {
  const winner = state.winners[0];
  const won = winner?.id === seat;
  return {
    won,
    title: won ? 'You win!' : `${winner?.name ?? 'Nobody'} wins`,
    text: won ? 'You played your last card.' : `${esc(winner?.name ?? '')} played their last card.`,
  };
}

export const turnToast = (what) => (what === 'doubt' ? 'Call bluff?' : what === 'lay' ? 'Your turn' : null);

// The same words the log uses, so a test can pin the call's name.
export { rankPlural };
