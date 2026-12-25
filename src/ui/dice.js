// The human side of Liar's dice: pick a face and how many, then Bid, or call the last
// bid a lie. Also the status line, the top bar's round counter and the result.
import { parseMove, bidText } from '../dice/rules.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class DiceHuman {
  constructor(hud, view) {
    this.hud = hud;
    this.view = view;
    this.pending = null;
    this.view.handlers.bid = (bid) => this.bid(bid);
    this.view.handlers.liar = () => this.liar();
  }

  chooseDiceBid(game, me) {
    return new Promise((resolve) => {
      this.pending = { game, me, resolve };
      this.view.setPicking(true);
    });
  }

  bid(bid) {
    const p = this.pending;
    if (!p) return;
    const { state } = p.game;
    if (!parseMove({ bid }, state.bid, { wild: state.wild, total: state.total })) return this.hud.toast(state.bid ? `Bid more than ${bidText(state.bid)}.` : 'Pick a face and how many.', 'warn');
    this.finish({ bid: { qty: bid.qty, face: bid.face } });
  }

  liar() {
    if (this.pending?.game.state.bid) this.finish({ liar: true });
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

  onCardClick() {}

  endTurn() {}
}

// The top bar: how many dice are left on the table.
export function gameInfo(state) {
  if (state.phase === 'setup' || state.phase === 'over' || !state.round) return '';
  return `<span title="Round ${state.round}: dice still on the table">Round ${state.round} · ${state.total} dice</span>`;
}

export function diceStatus(state, seat) {
  const human = !!state.players[seat]?.isHuman;
  const name = (i) => (i === seat && human ? 'You' : `<b>${esc(state.players[i]?.name ?? '')}</b>`);
  if (state.phase === 'over') return { text: `${name(state.winners[0]?.id)} won`, mine: false };
  if (state.phase === 'roll') return { text: `Round ${state.round} · everyone rolls`, mine: false };
  // Liar! called: the cups are about to come up.
  if (state.phase === 'bid' && state.caller != null && state.bid) return { text: `${state.caller === seat && human ? 'You call' : `${name(state.caller)} calls`} liar on ${bidText(state.bid)}!`, mine: false };
  if (state.phase === 'bid') {
    const mine = state.current === seat && human;
    if (mine) return { text: state.bid ? `<b>Your turn</b> · bid more than ${bidText(state.bid)}, or call <b>Liar!</b>` : '<b>Your turn</b> · open the bidding', mine };
    return { text: `${name(state.current)} is thinking…`, mine };
  }
  if (state.phase === 'reveal' && state.bid) {
    const honest = state.counted >= state.bid.qty;
    const who = state.loser === seat && human ? 'You lose' : `${name(state.loser)} loses`;
    return { text: `${state.counted} counted for ${bidText(state.bid)}: ${honest ? 'it stands' : 'short'}. ${who} a die.`, mine: false };
  }
  if (state.phase === 'between') return { text: 'Next round…', mine: false };
  return { text: 'Getting the cups out…', mine: false };
}

export function gameResult(state, seat = -1) {
  const winner = state.winners[0];
  const won = winner?.id === seat;
  return {
    won,
    title: won ? 'You win!' : `${winner?.name ?? 'Nobody'} wins`,
    text: won ? 'You’re the last one with dice.' : `${esc(winner?.name ?? '')} is the last one with dice.`,
  };
}

export const turnToast = (what) => (what === 'bid' ? 'Your bid' : null);
