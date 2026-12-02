// Pre-game room screen: invite link, seats, host controls and chat.
import { GAMES, CARD_GAMES, readCardsOpen, writeCardsOpen } from '../game/settings.js';
import { WORD_COUNTS } from '../wordle/rules.js';
import { SCORING } from '../judgement/rules.js';
import { LEVELS } from '../sudoku/rules.js';
import { ROUND_COUNTS } from '../leastcount/rules.js';
import { STACKS, BLINDS, blindsKey } from '../poker/rules.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function inviteLink(code) {
  return `${location.origin}${location.pathname}?room=${code}`;
}

const isLocalHost = () => ['localhost', '127.0.0.1', '[::1]', '::1'].includes(location.hostname);

async function copyText(text, input) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API needs https; fall back to selecting the field.
    input.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}

export class Lobby {
  // actions: { addBot, kick(id), words(n), scoring(key), level(key), rounds(n), stack(n), blinds(key), game(kind), start, leave, rules, voice(button), music }
  constructor(chat, actions) {
    this.chat = chat;
    this.actions = actions;
    this.layer = document.getElementById('lobby-layer');
    this.room = null;
    this.you = null;
    this.rows = new Map(); // member id -> seat row
    this.build();
  }

  build() {
    const backdrop = el('div', 'modal-backdrop');
    const box = el('div', 'modal wide lobby');
    backdrop.appendChild(box);

    const head = el('div', 'lobby-head');
    const title = el('div', 'lobby-title');
    title.append(el('span', 'muted', 'Room'), (this.codeEl = el('span', 'room-code')), (this.gameEl = el('span', 'room-game muted')));
    const leave = el('button', 'ghost', 'Leave room');
    leave.addEventListener('click', () => this.actions.leave());
    const rules = el('button', 'ghost', 'How to play');
    rules.addEventListener('click', () => this.actions.rules());
    this.voiceBtn = el('button', 'ghost voice-btn');
    this.voiceBtn.addEventListener('click', () => this.actions.voice(this.voiceBtn));
    this.musicBtn = el('button', 'ghost music-btn', '🎵 Music');
    this.musicBtn.title = 'Play YouTube songs for the room';
    this.musicBtn.addEventListener('click', () => this.actions.music());
    const headBtns = el('div', 'lobby-head-btns');
    headBtns.append(this.voiceBtn, this.musicBtn, rules, leave);
    head.append(title, headBtns);

    const invite = el('div', 'invite');
    this.linkInput = el('input');
    this.linkInput.readOnly = true;
    this.linkInput.addEventListener('focus', () => this.linkInput.select());
    const copy = el('button', 'primary', 'Copy invite link');
    copy.addEventListener('click', async () => {
      const ok = await copyText(this.linkInput.value, this.linkInput);
      copy.textContent = ok ? 'Copied!' : 'Press Ctrl+C';
      setTimeout(() => (copy.textContent = 'Copy invite link'), 1600);
    });
    invite.append(this.linkInput, copy);
    this.localNote = el('p', 'note warn', 'This link points at localhost, so it only works on this computer. To play with friends, open the game through your network address, a tunnel or a hosted server (see the README).');

    const cols = el('div', 'lobby-cols');
    const left = el('div', 'lobby-left');
    this.countEl = el('div', 'section-title');
    this.listEl = el('div', 'seats');
    this.addBotBtn = el('button', 'ghost add-bot', '+ Add a bot');
    this.addBotBtn.addEventListener('click', () => this.actions.addBot());
    const gameRow = el('div', 'opt-row');
    // Card games sit behind one Cards button, same as the picker. The phone
    // dropdown groups them instead, since a closed list can't fold a section.
    this.gameSeg = el('div', 'game-switch');
    const gameTop = el('div', 'seg games');
    const gameCards = el('div', 'seg games cards-panel');
    this.cardsBtn = el('button', 'cards-mini');
    this.cardsBtn.type = 'button';
    this.cardsBtn.innerHTML = '<span class="cards-chevron" aria-hidden="true"></span><span>Cards</span>';
    this.cardsBtn.setAttribute('aria-controls', 'lobby-cards');
    gameCards.id = 'lobby-cards';
    this.cardsPanel = gameCards;
    const applyCards = (open, remember) => {
      this.cardsPanel.hidden = !open;
      if (open) this.cardsPanel.removeAttribute('inert');
      else this.cardsPanel.setAttribute('inert', '');
      this.cardsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      this.gameSeg.classList.toggle('cards-open', open);
      if (remember) writeCardsOpen(open);
    };
    this.cardsBtn.addEventListener('click', () => applyCards(this.cardsBtn.getAttribute('aria-expanded') !== 'true', true));
    this.setCardsOpen = (open) => applyCards(open, false);
    applyCards(false, false);
    const cardsGroup = el('optgroup');
    cardsGroup.label = 'Cards';
    const loose = [];
    for (const [kind, g] of Object.entries(GAMES)) {
      const b = el('button', null, g.name);
      b.dataset.v = kind;
      b.addEventListener('click', () => this.isHost && this.actions.game(kind));
      (CARD_GAMES.has(kind) ? gameCards : gameTop).appendChild(b);
      const o = el('option', null, g.name);
      o.value = kind;
      if (CARD_GAMES.has(kind)) cardsGroup.appendChild(o);
      else loose.push(o);
    }
    gameTop.appendChild(this.cardsBtn);
    this.gameSeg.append(gameTop, gameCards);
    // On phones a dropdown instead of the buttons, which wrap untidily there (style.css
    // shows one or the other).
    this.gameSelect = el('select', 'game-select');
    this.gameSelect.setAttribute('aria-label', 'Game');
    this.gameSelect.appendChild(cardsGroup);
    for (const o of loose) this.gameSelect.appendChild(o);
    this.gameSelect.addEventListener('change', () => this.isHost && this.actions.game(this.gameSelect.value));
    gameRow.append(el('span', null, 'Game'), this.gameSeg, this.gameSelect);
    // Wordle: how many words a game is.
    this.wordsRow = el('div', 'opt-row');
    this.wordsSeg = el('div', 'seg');
    for (const n of WORD_COUNTS) {
      const b = el('button', null, String(n));
      b.dataset.v = String(n);
      b.addEventListener('click', () => this.isHost && this.actions.words(n));
      this.wordsSeg.appendChild(b);
    }
    this.wordsRow.append(el('span', null, 'Words'), this.wordsSeg);
    // Judgement: how a round scores.
    this.scoringRow = el('div', 'opt-row');
    this.scoringSeg = el('div', 'seg');
    for (const [key, s] of Object.entries(SCORING)) {
      const b = el('button', null, s.name);
      b.dataset.v = key;
      b.title = s.hint;
      b.addEventListener('click', () => this.isHost && this.actions.scoring(key));
      this.scoringSeg.appendChild(b);
    }
    this.scoringRow.append(el('span', null, 'Scoring'), this.scoringSeg);
    this.scoringHint = el('p', 'muted small scoring-hint');
    // Sudoku: how hard the puzzle is.
    this.levelRow = el('div', 'opt-row');
    this.levelSeg = el('div', 'seg');
    for (const [key, l] of Object.entries(LEVELS)) {
      const b = el('button', null, l.name);
      b.dataset.v = key;
      b.title = l.hint;
      b.addEventListener('click', () => this.isHost && this.actions.level(key));
      this.levelSeg.appendChild(b);
    }
    this.levelRow.append(el('span', null, 'Level'), this.levelSeg);
    // Least Count: how many rounds.
    this.roundsRow = el('div', 'opt-row');
    this.roundsSeg = el('div', 'seg');
    for (const n of ROUND_COUNTS) {
      const b = el('button', null, String(n));
      b.dataset.v = String(n);
      b.addEventListener('click', () => this.isHost && this.actions.rounds(n));
      this.roundsSeg.appendChild(b);
    }
    this.roundsRow.append(el('span', null, 'Rounds'), this.roundsSeg);
    // Poker: starting stack and blinds.
    this.stackRow = el('div', 'opt-row');
    this.stackSeg = el('div', 'seg');
    for (const n of STACKS) {
      const b = el('button', null, n.toLocaleString('en-US'));
      b.dataset.v = String(n);
      b.addEventListener('click', () => this.isHost && this.actions.stack(n));
      this.stackSeg.appendChild(b);
    }
    this.stackRow.append(el('span', null, 'Stack'), this.stackSeg);
    this.blindsRow = el('div', 'opt-row');
    this.blindsSeg = el('div', 'seg');
    for (const b of BLINDS) {
      const btn = el('button', null, blindsKey(b));
      btn.dataset.v = blindsKey(b);
      btn.addEventListener('click', () => this.isHost && this.actions.blinds(blindsKey(b)));
      this.blindsSeg.appendChild(btn);
    }
    this.blindsRow.append(el('span', null, 'Blinds'), this.blindsSeg);
    // Pool: who plays.
    this.poolHint = el('p', 'muted small pool-hint', 'Pool is one on one, or two against two with four players (partners alternate). Anyone else watches.');
    this.litHint = el('p', 'muted small pool-hint', 'Literature is six players, two teams of three, or eight as four against four. Empty seats fill with bots.');
    this.startBtn = el('button', 'primary big', 'Start game');
    this.startBtn.addEventListener('click', () => this.actions.start());
    this.waitEl = el('p', 'muted waiting-host');
    left.append(this.countEl, this.listEl, gameRow, this.wordsRow, this.scoringRow, this.scoringHint, this.levelRow, this.roundsRow, this.stackRow, this.blindsRow, this.poolHint, this.litHint, this.startBtn, this.waitEl);

    const right = el('div', 'lobby-right');
    right.appendChild(el('div', 'section-title', 'Chat'));
    this.chatSlot = el('div', 'chat-slot');
    right.appendChild(this.chatSlot);
    cols.append(left, right);

    this.noteEl = el('p', 'note');
    box.append(head, invite, this.localNote, this.noteEl, cols);
    this.setVoice('off', new Set());
    this.root = backdrop;
  }

  get isHost() {
    return this.room && this.room.hostId === this.you;
  }

  show() {
    if (!this.root.isConnected) this.layer.appendChild(this.root);
    this.chat.mount(this.chatSlot);
  }

  hide() {
    this.root.remove();
  }

  get shown() {
    return this.root.isConnected;
  }

  update(room, you) {
    this.room = room;
    this.you = you;
    const host = this.isHost;
    this.codeEl.textContent = room.code;
    this.gameEl.textContent = GAMES[room.game]?.name ?? '';
    this.linkInput.value = inviteLink(room.code);
    this.localNote.style.display = isLocalHost() ? '' : 'none';

    const seated = room.members.filter((m) => !m.left);
    const players = seated.length;
    this.countEl.textContent = `Players ${Math.min(players, room.max)}/${room.max}`;
    this.listEl.innerHTML = '';
    this.rows.clear();
    // Who'd sit out: past the table's size, or (pool with three) past two.
    const seats = room.seats ?? room.max;
    seated.forEach((m, i) => {
      const row = el('div', `seat${m.id === you ? ' me' : ''}${i >= seats ? ' bench' : ''}`);
      const icon = m.kind === 'bot' ? '🤖' : m.id === room.hostId ? '👑' : '🙂';
      row.appendChild(el('span', 'seat-icon', icon));
      const name = el('span', 'seat-name', m.name);
      row.appendChild(name);
      if (m.voice) {
        row.classList.add('voice');
        row.classList.toggle('mic-off', m.voice === 'muted');
        const mic = row.appendChild(el('span', 'mic'));
        mic.title = m.voice === 'muted' ? 'In voice chat (muted)' : 'In voice chat';
      }
      this.rows.set(m.id, row);
      const tags = [];
      if (m.id === you) tags.push('you');
      if (m.id === room.hostId) tags.push('host');
      if (m.kind === 'bot') tags.push('computer');
      if (m.kind === 'human' && !m.connected) tags.push('reconnecting…');
      if (i >= room.max) tags.push('next game');
      else if (i >= seats) tags.push('watches');
      if (tags.length) row.appendChild(el('span', 'seat-tags', tags.join(' · ')));
      if (host && m.id !== you) {
        const kick = el('button', 'ghost small', 'Remove');
        kick.addEventListener('click', () => this.actions.kick(m.id));
        row.appendChild(kick);
      }
      this.listEl.appendChild(row);
    });
    // The seats still free, in one row (not one each: a room has up to eight), with the
    // host's button to fill one with a bot.
    const open = room.max - players;
    if (open > 0) {
      const row = el('div', 'seat empty');
      row.appendChild(el('span', 'seat-tags', `${open} open seat${open === 1 ? '' : 's'}${host ? ' · invite a friend' : ''}`));
      if (host && room.status === 'lobby') row.appendChild(this.addBotBtn);
      this.listEl.appendChild(row);
    }
    const wordle = room.game === 'wordle';
    this.wordsRow.style.display = wordle ? '' : 'none';
    this.poolHint.style.display = room.game === 'pool' ? '' : 'none';
    this.litHint.style.display = room.game === 'literature' ? '' : 'none';
    const judgement = room.game === 'judgement';
    this.scoringRow.style.display = this.scoringHint.style.display = judgement ? '' : 'none';
    this.scoringHint.textContent = SCORING[room.scoring]?.hint ?? '';
    this.levelRow.style.display = room.game === 'sudoku' ? '' : 'none';
    this.roundsRow.style.display = room.game === 'leastcount' ? '' : 'none';
    const poker = room.game === 'poker';
    this.stackRow.style.display = this.blindsRow.style.display = poker ? '' : 'none';
    if (!this.cardsReady) {
      this.setCardsOpen(readCardsOpen(room.game));
      this.cardsReady = true;
    }
    this.cardsBtn.classList.toggle('on', this.cardsPanel.hidden && CARD_GAMES.has(room.game));
    for (const [seg, value] of [[this.gameSeg, room.game], [this.wordsSeg, String(room.words)], [this.scoringSeg, room.scoring], [this.levelSeg, room.level], [this.roundsSeg, String(room.rounds)], [this.stackSeg, String(room.stack)], [this.blindsSeg, room.blinds]]) {
      const buttons = seg === this.gameSeg ? seg.querySelectorAll('button[data-v]') : seg.children;
      for (const b of buttons) {
        b.classList.toggle('on', b.dataset.v === value);
        b.disabled = (!host || room.status !== 'lobby') && b.dataset.v !== value;
      }
      seg.classList.toggle('readonly', !host);
    }
    this.gameSelect.value = room.game;
    this.gameSelect.disabled = !host || room.status !== 'lobby';
    this.startBtn.style.display = host ? '' : 'none';
    this.startBtn.disabled = (room.game === 'literature' ? players < 1 : players < 2) || room.status !== 'lobby';
    const hostName = room.members.find((m) => m.id === room.hostId)?.name ?? 'the host';
    this.waitEl.textContent = host
      ? (room.game === 'literature' || players >= 2) ? '' : 'You need at least one more player — invite a friend or add a bot.'
      : room.status === 'playing' ? 'A game is in progress…' : `Waiting for ${hostName} to start the game…`;
  }

  // The voice chat button, and who in the list is talking right now.
  setVoice(state, talking) {
    this.voiceBtn.textContent = state === 'off' ? '🎙️ Join voice' : state === 'muted' ? '🎙️ Mic off' : '🎙️ Mic on';
    this.voiceBtn.classList.toggle('on', state === 'on');
    this.voiceBtn.classList.toggle('mic-off', state === 'muted');
    for (const [id, row] of this.rows) row.classList.toggle('talking', talking.has(id));
  }

  notice(text, kind = 'warn') {
    this.noteEl.textContent = text;
    this.noteEl.className = `note ${kind === 'warn' ? 'warn' : 'info'}`;
    clearTimeout(this.noteTimer);
    this.noteTimer = setTimeout(() => (this.noteEl.textContent = ''), 8000);
  }
}
