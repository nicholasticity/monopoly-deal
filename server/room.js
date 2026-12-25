// A multiplayer room: lobby, chat and one authoritative game at a time. Remote
// players answer the engine's decisions over their socket; bots, and humans who
// time out or drop, are played by the regular AI.
import { Game, GameAborted } from '../src/game/engine.js';
import { AIController } from '../src/game/ai.js';
import * as R from '../src/game/rules.js';
import { CallBridgeGame } from '../src/callbridge/engine.js';
import { CallBridgeAI } from '../src/callbridge/ai.js';
import { BingoGame } from '../src/bingo/engine.js';
import { BingoAI } from '../src/bingo/ai.js';
import { validGrid } from '../src/bingo/rules.js';
import { WordleGame } from '../src/wordle/engine.js';
import { WordleAI } from '../src/wordle/ai.js';
import { DEFAULT_WORDS, WORD_COUNTS } from '../src/wordle/rules.js';
import { JudgementGame } from '../src/judgement/engine.js';
import { JudgementAI } from '../src/judgement/ai.js';
import { SCORING, DEFAULT_SCORING } from '../src/judgement/rules.js';
import { PoolGame } from '../src/pool/engine.js';
import { PoolAI } from '../src/pool/ai.js';
import { seatsFor, SET_PLAYERS } from '../src/pool/rules.js';
import { SudokuGame } from '../src/sudoku/engine.js';
import { SudokuAI } from '../src/sudoku/ai.js';
import { LEVELS, DEFAULT_LEVEL } from '../src/sudoku/rules.js';
import { LeastCountGame } from '../src/leastcount/engine.js';
import { LeastCountAI } from '../src/leastcount/ai.js';
import { ROUND_COUNTS, DEFAULT_ROUNDS } from '../src/leastcount/rules.js';
import { PokerGame } from '../src/poker/engine.js';
import { PokerAI } from '../src/poker/ai.js';
import { BluffGame } from '../src/bluff/engine.js';
import { BluffAI } from '../src/bluff/ai.js';
import { LiteratureGame } from '../src/literature/engine.js';
import { LiteratureAI } from '../src/literature/ai.js';
import { DiceGame } from '../src/dice/engine.js';
import { DiceAI } from '../src/dice/ai.js';
import { ONES, DEFAULT_ONES } from '../src/dice/rules.js';
import { DoodleGame } from '../src/doodle/engine.js';
import { DoodleAI } from '../src/doodle/ai.js';
import { DRAW_SECONDS, PICK_SECONDS, LAP_COUNTS, DEFAULT_LAPS } from '../src/doodle/rules.js';
import { STACKS, DEFAULT_STACK, BLINDS, DEFAULT_BLINDS, blindsKey } from '../src/poker/rules.js';
import { GAMES, DEFAULT_GAME, BOT_NAMES, MAX_PLAYERS, TIMEOUTS, botDelay, paceFor, maxFor, POOL_RULES } from '../src/game/settings.js';
import { Viewer } from './viewer.js';
import { videoId, QUEUE_MAX } from '../src/net/youtube.js';

const MAX_MEMBERS = MAX_PLAYERS + 3; // a few spectators may watch a running game
const CHAT_KEEP = 60;
const LOG_KEEP = 300;
// How long a dropped player keeps their seat before a bot takes over.
const RECONNECT_GRACE_MS = 15_000;
// How long a lobby member who dropped stays listed.
const LOBBY_GRACE_MS = 30_000;
// How long a room with nobody connected survives.
const EMPTY_ROOM_MS = 5 * 60_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A YouTube video's title, from YouTube's public oEmbed lookup. null if it can't be
// had; false if YouTube says the video can't be played in other sites (or doesn't exist).
export async function youtubeTitle(id) {
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    // 401/403: embedding is turned off; 400/404: no such video.
    if ([400, 401, 403, 404].includes(res.status)) return false;
    if (!res.ok) return null;
    const { title } = await res.json();
    return typeof title === 'string' ? title : null;
  } catch {
    return null;
  }
}
// Titles end up on other players' screens (as plain text), so keep them short and clean.
const cleanTitle = (t) => String(t).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const ACTION_KINDS = new Set(['bank', 'property', 'moveWild', 'rent', 'action', 'end']);
// Each game's engine and bot.
const ENGINES = { deal: [Game, AIController], callbridge: [CallBridgeGame, CallBridgeAI], judgement: [JudgementGame, JudgementAI], bingo: [BingoGame, BingoAI], wordle: [WordleGame, WordleAI], pool: [PoolGame, PoolAI], sudoku: [SudokuGame, SudokuAI], leastcount: [LeastCountGame, LeastCountAI], poker: [PokerGame, PokerAI], bluff: [BluffGame, BluffAI], literature: [LiteratureGame, LiteratureAI], doodle: [DoodleGame, DoodleAI], liarsdice: [DiceGame, DiceAI] };
// Decisions everyone makes at the same time (Bingo grids, Wordle guesses, Sudoku
// numbers, Doodle guesses): each player sees only their own clock.
const TOGETHER = new Set(['arrange', 'guess', 'cell', 'answer']);
// What a player is told when the clock runs out on a decision, where it isn't the bot
// answering for them. Pool: no bot shoots for you; the shot is lost as a foul (the
// engine says so to everyone), and after two in a row your shots pass the same way
// until you're back.
const LAPSES = {
  shot: { once: null, away: (name) => `${name} ran out of time twice, so their shots go to the other side as fouls until they’re back.` },
};

// Names end up in the HTML of other players' screens, so keep them plain.
export function cleanName(raw) {
  const name = String(raw ?? '')
    .replace(/[\u0000-\u001f<>&"'`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16)
    .trim();
  return !name || /^you$/i.test(name) ? 'Player' : name;
}

export class Room {
  // timeScale shortens every pause and bot delay (tests use 0). game: which game
  // the room plays (the host can change it in the lobby).
  // titleOf(videoId): looks up a song's title (youtubeTitle, or a stand-in for tests).
  constructor(code, onClose, { timeScale = 1, game = DEFAULT_GAME, titleOf = youtubeTitle } = {}) {
    this.code = code;
    this.onClose = onClose;
    this.timeScale = timeScale;
    this.members = [];
    this.hostId = null;
    this.kind = GAMES[game] ? game : DEFAULT_GAME;
    // Wordle: how many words a game is.
    this.words = DEFAULT_WORDS;
    // Judgement: how it's scored (high, medium or low).
    this.scoring = DEFAULT_SCORING;
    // Sudoku: how hard the puzzle is.
    this.level = DEFAULT_LEVEL;
    // Least Count: how many rounds a game is.
    this.rounds = DEFAULT_ROUNDS;
    // Doodle: how many times everyone draws.
    this.laps = DEFAULT_LAPS;
    // Liar's dice: whether ones are wild.
    this.ones = DEFAULT_ONES;
    // Poker: starting stack and blinds (10/20 on 1,000).
    this.stack = DEFAULT_STACK;
    // Pool: 8-ball, or own sets (three to five players, a set of balls each).
    this.poolRules = '8ball';
    this.blinds = blindsKey(DEFAULT_BLINDS);
    this.status = 'lobby';
    this.game = null;
    this.chat = [];
    this.log = [];
    this.waitingFor = null;
    this.seq = 0;
    this.reqSeq = 0;
    this.gameNo = 0;
    this.emptyTimer = null;
    this.closed = false;
    // The room's music, heard by everyone together (each browser plays it from YouTube):
    // a queue of { key, vid, title, by } whose first is playing (or paused), and where:
    // pos seconds in at time `at` (ms).
    this.titleOf = titleOf;
    this.music = { queue: [], playing: false, pos: 0, at: Date.now(), next: 1 };
  }

  // ---------- membership ----------

  get humans() {
    return this.members.filter((m) => m.kind === 'human');
  }

  member(id) {
    return this.members.find((m) => m.id === id) || null;
  }

  uniqueName(name, self = null) {
    const taken = (n) => this.members.some((m) => m !== self && !m.left && m.name.toLowerCase() === n.toLowerCase());
    if (!taken(name)) return name;
    for (let i = 2; ; i++) {
      const n = `${name.slice(0, 13)} ${i}`;
      if (!taken(n)) return n;
    }
  }

  // Returns the member, or an error string.
  join(conn, clientId, rawName) {
    const existing = this.members.find((m) => m.clientId === clientId && m.kind === 'human' && !m.left);
    if (existing) {
      this.attach(existing, conn);
      return existing;
    }
    // Back from another tab or device (a new client id): the same name takes back a
    // place whose player has lost their connection. One still connected keeps theirs.
    const name = cleanName(rawName);
    const claim = this.members.find((m) => m.kind === 'human' && !m.left && !m.conn && m.name.toLowerCase() === name.toLowerCase());
    if (claim) {
      claim.clientId = clientId;
      this.attach(claim, conn);
      return claim;
    }
    if (this.humans.filter((m) => !m.left).length >= MAX_PLAYERS || this.members.length >= MAX_MEMBERS) return 'That room is full.';
    // A new player bumps a bot from the lobby if the table is full.
    if (this.status === 'lobby' && this.members.length >= MAX_PLAYERS) {
      const bot = this.members.findLast((m) => m.kind === 'bot');
      if (!bot) return 'That room is full.';
      this.remove(bot);
    }
    const m = {
      id: ++this.seq,
      clientId,
      kind: 'human',
      name: this.uniqueName(name),
      conn: null,
      seat: -1,
      away: false,
      left: false,
      pending: null,
      misses: 0,
      known: new Map(),
      dropTimer: null,
      chatTimes: [],
      musicTimes: [],
      voice: null, // in voice chat: 'on' or 'muted'
    };
    this.members.push(m);
    if (!this.hostId) this.hostId = m.id;
    this.attach(m, conn);
    this.system(`${m.name} joined${this.status === 'playing' ? ' and is watching — they’ll be dealt in next game' : ''}.`);
    return m;
  }

  attach(m, conn) {
    if (m.conn && m.conn !== conn) {
      // Same player opened the game again elsewhere; the newest tab wins.
      const old = m.conn;
      old.member = null;
      old.room = null;
      old.drop();
    }
    conn.member = m;
    conn.room = this;
    m.conn = conn;
    m.known = new Map();
    clearTimeout(m.dropTimer);
    clearTimeout(this.emptyTimer);
    const wasAway = m.away;
    m.away = false;
    // A new connection says again whether it's in voice chat.
    m.voice = null;
    m.misses = 0;
    conn.send({ type: 'joined', code: this.code, you: m.id });
    conn.send({ type: 'history', chat: this.chat, log: this.log });
    if (this.music.queue.length) conn.send(this.musicMessage());
    if (this.status === 'playing') {
      this.sendGame(m);
      this.sendState(m);
      if (m.pending) this.sendRequest(m);
      conn.send(this.waitingMessage(m));
      if (wasAway) this.system(`${m.name} is back.`);
    }
    this.broadcastRoom();
  }

  // Socket closed without saying goodbye: hold the seat for a while.
  disconnected(m) {
    m.conn = null;
    m.voice = null;
    clearTimeout(m.dropTimer);
    if (this.status === 'playing' && m.seat >= 0) {
      m.dropTimer = setTimeout(() => {
        if (m.conn) return;
        m.away = true;
        this.system(`${m.name} lost connection — a bot is playing for them.`);
        this.delegate(m);
        this.broadcastRoom();
      }, RECONNECT_GRACE_MS);
    } else {
      m.dropTimer = setTimeout(() => {
        if (!m.conn) this.leave(m, 'left');
      }, LOBBY_GRACE_MS);
    }
    this.broadcastRoom();
    this.checkEmpty();
  }

  leave(m, verb = 'left') {
    clearTimeout(m.dropTimer);
    m.voice = null;
    if (m.conn) {
      const conn = m.conn;
      m.conn = null;
      conn.member = null;
      conn.room = null;
    }
    if (this.status === 'playing' && m.seat >= 0) {
      // Keep the seat so the game can go on; a bot finishes it.
      m.left = true;
      m.away = true;
      this.delegate(m);
      this.system(`${m.name} ${verb} — a bot takes over their cards.`);
    } else {
      this.remove(m);
      this.system(`${m.name} ${verb}.`);
    }
    this.fixHost();
    this.broadcastRoom();
    this.checkEmpty();
  }

  remove(m) {
    this.members = this.members.filter((x) => x !== m);
  }

  fixHost() {
    const host = this.member(this.hostId);
    if (host && host.kind === 'human' && !host.left) return;
    const next = this.humans.find((m) => !m.left && m.conn) || this.humans.find((m) => !m.left);
    this.hostId = next ? next.id : null;
    if (next) this.system(`${next.name} is now the host.`);
  }

  checkEmpty() {
    clearTimeout(this.emptyTimer);
    if (this.humans.some((m) => m.conn)) return;
    this.emptyTimer = setTimeout(() => this.close(), EMPTY_ROOM_MS);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.emptyTimer);
    this.game?.abort();
    for (const m of this.members) {
      clearTimeout(m.dropTimer);
      this.delegate(m);
    }
    this.onClose(this);
  }

  // ---------- lobby commands ----------

  isHost(m) {
    return m.id === this.hostId;
  }

  addBot(m) {
    if (!this.isHost(m) || this.status !== 'lobby' || this.members.length >= maxFor(this.kind, this.poolRules)) return;
    const used = new Set(this.members.map((x) => x.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) || this.uniqueName('Bot');
    this.members.push({ id: ++this.seq, kind: 'bot', name, seat: -1, away: false, left: false });
    this.broadcastRoom();
  }

  kick(m, id) {
    const target = this.member(id);
    if (!this.isHost(m) || this.status !== 'lobby' || !target || target === m) return;
    if (target.kind === 'bot') {
      this.remove(target);
      this.broadcastRoom();
      return;
    }
    const conn = target.conn;
    conn?.send({ type: 'kicked' });
    this.leave(target, 'was removed by the host');
    conn?.drop();
  }

  setScoring(m, key) {
    if (!this.isHost(m) || this.status !== 'lobby' || !SCORING[key]) return;
    this.scoring = key;
    this.broadcastRoom();
  }

  setRounds(m, n) {
    if (!this.isHost(m) || this.status !== 'lobby' || !ROUND_COUNTS.includes(n)) return;
    this.rounds = n;
    this.broadcastRoom();
  }

  setLaps(m, n) {
    if (!this.isHost(m) || this.status !== 'lobby' || !LAP_COUNTS.includes(n)) return;
    this.laps = n;
    this.broadcastRoom();
  }

  setOnes(m, key) {
    if (!this.isHost(m) || this.status !== 'lobby' || !ONES[key]) return;
    this.ones = key;
    this.broadcastRoom();
  }

  setStack(m, n) {
    const stack = Number(n);
    if (!this.isHost(m) || this.status !== 'lobby' || !STACKS.includes(stack)) return;
    this.stack = stack;
    this.broadcastRoom();
  }

  setBlinds(m, key) {
    if (!this.isHost(m) || this.status !== 'lobby' || !BLINDS.some((b) => blindsKey(b) === key)) return;
    this.blinds = key;
    this.broadcastRoom();
  }

  setPoolRules(m, key) {
    if (!this.isHost(m) || this.status !== 'lobby' || !POOL_RULES[key]) return;
    this.poolRules = key;
    this.broadcastRoom();
  }

  setLevel(m, key) {
    if (!this.isHost(m) || this.status !== 'lobby' || !LEVELS[key]) return;
    this.level = key;
    this.broadcastRoom();
  }

  setWords(m, n) {
    if (!this.isHost(m) || this.status !== 'lobby' || !WORD_COUNTS.includes(n)) return;
    this.words = n;
    this.broadcastRoom();
  }

  setGame(m, kind) {
    if (!this.isHost(m) || this.status !== 'lobby' || !GAMES[kind] || kind === this.kind) return;
    this.kind = kind;
    this.system(`${m.name} picked ${GAMES[kind].name}.`);
    this.broadcastRoom();
  }

  say(m, text) {
    const now = Date.now();
    m.chatTimes = m.chatTimes.filter((t) => now - t < 10_000);
    if (m.chatTimes.length >= 8) return;
    m.chatTimes.push(now);
    const clean = String(text ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
    if (clean) this.pushChat({ from: m.id, name: m.name, text: clean });
  }

  system(text) {
    this.pushChat({ system: true, text });
  }

  pushChat(msg) {
    const entry = { ...msg, at: Date.now() };
    this.chat.push(entry);
    if (this.chat.length > CHAT_KEEP) this.chat.shift();
    this.broadcast({ type: 'chat', ...entry });
  }

  // ---------- music ----------

  // Where the music is now: the queue, and how far into the first song.
  musicMessage() {
    const m = this.music;
    const pos = m.pos + (m.playing ? (Date.now() - m.at) / 1000 : 0);
    return { type: 'music', queue: m.queue.map(({ key, vid, title, by }) => ({ key, vid, title, by })), playing: m.playing, pos };
  }

  // Anyone in the room may change the music: add a song, play, pause, skip, take one
  // off the queue. A browser also says when the song ended (or can't play), naming it,
  // so the first to say so moves the queue on and the rest are ignored.
  musicOp(m, v) {
    const now = Date.now();
    m.musicTimes = (m.musicTimes ?? []).filter((t) => now - t < 10_000);
    if (m.musicTimes.length >= 12) return;
    m.musicTimes.push(now);
    const music = this.music;
    const current = music.queue[0];
    const here = () => music.pos + (music.playing ? (now - music.at) / 1000 : 0);
    switch (v?.op) {
      case 'add': {
        const vid = videoId(v.url);
        if (!vid) return m.conn?.send({ type: 'toast', text: 'That isn’t a YouTube link.', kind: 'warn' });
        if (music.queue.length >= QUEUE_MAX) return m.conn?.send({ type: 'toast', text: 'The music queue is full.', kind: 'warn' });
        const item = { key: music.next++, vid, title: null, by: m.name };
        music.queue.push(item);
        if (music.queue.length === 1) Object.assign(music, { playing: true, pos: 0, at: now });
        this.lookUpTitle(item, m);
        break;
      }
      // A playlist's songs, read from it by the browser that added it.
      case 'addMany': {
        const room = QUEUE_MAX - music.queue.length;
        if (room <= 0) return m.conn?.send({ type: 'toast', text: 'The music queue is full.', kind: 'warn' });
        const all = Array.isArray(v.ids) ? v.ids.filter((id) => typeof id === 'string' && videoId(id) === id) : [];
        if (!all.length) return m.conn?.send({ type: 'toast', text: 'That playlist has no songs that can be added.', kind: 'warn' });
        const items = all.slice(0, room).map((vid) => ({ key: music.next++, vid, title: null, by: m.name }));
        if (!music.queue.length) Object.assign(music, { playing: true, pos: 0, at: now });
        music.queue.push(...items);
        const n = items.length;
        this.system(`🎵 ${m.name} added ${n} song${n === 1 ? '' : 's'} from a playlist${all.length > n ? ` (the queue holds ${QUEUE_MAX}, so ${all.length - n} were left out)` : ''}.`);
        this.lookUpTitles(items, m);
        break;
      }
      case 'play':
        if (!current || music.playing) return;
        Object.assign(music, { playing: true, at: now });
        break;
      case 'pause':
        if (!current || !music.playing) return;
        Object.assign(music, { playing: false, pos: here(), at: now });
        break;
      case 'skip':
      case 'ended':
        if (!current || v.key !== current.key) return;
        if (v.op === 'skip') this.system(`${m.name} skipped ${current.title ? `“${current.title}”` : 'a song'}.`);
        this.nextSong();
        break;
      case 'remove': {
        const i = music.queue.findIndex((x) => x.key === v.key);
        if (i <= 0) return;
        music.queue.splice(i, 1);
        break;
      }
      default:
        return;
    }
    this.broadcast(this.musicMessage());
  }

  nextSong() {
    const music = this.music;
    music.queue.shift();
    Object.assign(music, { playing: music.queue.length > 0, pos: 0, at: Date.now() });
  }

  // Fills in a song's title once YouTube says it; a video YouTube won't let other sites
  // play comes off the queue (and whoever added it is told).
  async lookUpTitle(item, m) {
    const title = await this.titleOf(item.vid);
    if (this.closed || !this.music.queue.includes(item)) return;
    if (title === false) {
      const wasPlaying = this.music.queue[0] === item;
      if (wasPlaying) this.nextSong();
      else this.music.queue.splice(this.music.queue.indexOf(item), 1);
      m.conn?.send({ type: 'toast', text: 'That video can’t be played here (its owner doesn’t allow it). Try another link.', kind: 'warn' });
    } else {
      item.title = title ? cleanTitle(title) : 'YouTube video';
      this.system(`🎵 ${item.by} added “${item.title}”.`);
    }
    this.broadcast(this.musicMessage());
  }

  // Titles for a playlist's songs, a few lookups at a time; the songs YouTube won't let
  // other sites play come off the queue, with one note about them at the end.
  async lookUpTitles(items, m) {
    const todo = items.slice();
    let gone = 0;
    const worker = async () => {
      for (let item; (item = todo.shift()); ) {
        const title = await this.titleOf(item.vid);
        if (this.closed) return;
        if (!this.music.queue.includes(item)) continue;
        if (title === false) {
          gone++;
          if (this.music.queue[0] === item) this.nextSong();
          else this.music.queue.splice(this.music.queue.indexOf(item), 1);
        } else {
          item.title = title ? cleanTitle(title) : 'YouTube video';
        }
        this.musicSoon();
      }
    };
    await Promise.all([1, 2, 3, 4].map(worker));
    if (gone && !this.closed) m.conn?.send({ type: 'toast', text: `${gone} song${gone === 1 ? '' : 's'} from the playlist can’t be played here, so ${gone === 1 ? 'it was' : 'they were'} left out.`, kind: 'warn' });
  }

  // The queue to everyone shortly (many changes at once go out together).
  musicSoon() {
    if (this.musicTimer) return;
    this.musicTimer = setTimeout(() => {
      this.musicTimer = null;
      if (!this.closed) this.broadcast(this.musicMessage());
    }, 200);
  }

  // ---------- voice chat ----------

  setVoice(m, on, muted) {
    const voice = on ? (muted ? 'muted' : 'on') : null;
    if (m.voice === voice) return;
    m.voice = voice;
    this.broadcastRoom();
  }

  // Pool: the shooter's cue as they line it up, passed on so everyone sees it move. Only
  // from whoever's shot it is, and only numbers (the browser sends a few a second).
  relayAim(m, v) {
    const g = this.game;
    if (!g || g.kind !== 'pool' || g.state.phase !== 'aim' || g.state.current !== m.seat || m.away) return;
    const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    const dx = num(v?.dx);
    const dy = num(v?.dy);
    if (dx == null || dy == null || (dx === 0 && dy === 0)) return;
    const cue = v.cue && num(v.cue.x) != null && num(v.cue.y) != null ? { x: v.cue.x, y: v.cue.y } : null;
    const spin = v.spin && num(v.spin.x) != null && num(v.spin.y) != null ? { x: Math.max(-1, Math.min(1, v.spin.x)), y: Math.max(-1, Math.min(1, v.spin.y)) } : null;
    const msg = { type: 'aim', seat: m.seat, dx, dy, pull: Math.max(0, Math.min(1, num(v.pull) ?? 0)), cue, spin };
    for (const x of this.humans) if (x !== m) x.conn?.send(msg);
  }

  // Doodle: the drawer's pen. Only from whoever's turn it is to draw; the engine checks
  // and cleans the strokes. Someone a bot is drawing for draws again by pressing I'm back.
  drawDoodle(m, v) {
    const g = this.game;
    if (!g || g.kind !== 'doodle' || m.seat < 0 || m.away || !v || typeof v !== 'object') return;
    g.draw(m.seat, v.ops, Number.isInteger(v.seq) ? v.seq : 0);
  }

  // Passes a voice connection offer or answer to another member in voice chat.
  // The audio itself goes directly between the players.
  relay(m, to, data) {
    const target = this.member(to);
    const sdp = data?.sdp;
    if (!m.voice || !target?.voice || target === m || typeof data.sid !== 'string') return;
    if (!sdp || (sdp.type !== 'offer' && sdp.type !== 'answer') || typeof sdp.sdp !== 'string') return;
    target.conn?.send({ type: 'rtc', from: m.id, data: { sid: data.sid.slice(0, 40), sdp: { type: sdp.type, sdp: sdp.sdp } } });
  }

  back(m) {
    if (!m.away || m.left) return;
    m.away = false;
    m.misses = 0;
    this.system(`${m.name} is back.`);
    this.broadcastRoom();
  }

  // ---------- the game ----------

  // How many of the members play the next game: everyone up to the table's size;
  // pool's 8-ball seats everyone as two teams, own sets up to five. The rest watch.
  seatCount() {
    const n = Math.min(this.members.length, MAX_PLAYERS);
    if (this.kind === 'pool' && this.poolRules === 'sets') return Math.min(n, SET_PLAYERS.at(-1));
    if (this.kind === 'pool') return Math.min(n, seatsFor(n));
    if (this.kind === 'literature') return n > 6 ? Math.min(n, 8) : n;
    return Math.min(n, maxFor(this.kind));
  }

  // Literature needs six or eight. Empty seats fill with bots: up to six, or up to eight once seven are already here.
  fillLiterature() {
    if (this.kind !== 'literature') return;
    const target = this.members.length > 6 ? 8 : 6;
    while (this.members.length < target) {
      const used = new Set(this.members.map((x) => x.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) || this.uniqueName('Bot');
      this.members.push({ id: ++this.seq, kind: 'bot', name, seat: -1, away: false, left: false });
    }
  }

  start(m) {
    if (!this.isHost(m) || this.status !== 'lobby') return;
    this.fillLiterature();
    const seated = this.members.slice(0, this.seatCount());
    if (seated.length < 2) return;
    const [Engine, Bot] = ENGINES[this.kind];
    const players = seated.map((s, i) => {
      s.seat = i;
      s.away = false;
      s.misses = 0;
      s.ai = new Bot({ delay: botDelay(this.kind) * this.timeScale });
      return { name: s.name, controller: s.kind === 'bot' ? s.ai : new SeatController(this, s) };
    });
    for (const s of this.members.slice(seated.length)) s.seat = -1;
    this.viewers = seated.map((_, i) => new Viewer(i));
    this.spectator = new Viewer(-1);
    this.log = [];
    this.waitingFor = null;
    this.gameNo++;
    // The server has no renderer; the "view" just paces the game so clients can animate.
    // In Wordle the speed is only how fast the bots think; the pauses stay put.
    const pace = paceFor(this.kind);
    const view = { sync: (g, ms) => sleep(ms * pace * this.timeScale) };
    // Doodle's turns run on the clock; tests (timeScale 0) keep them short.
    const doodle = this.kind === 'doodle' && this.timeScale < 1 ? { drawMs: Math.max(0.03, this.timeScale) * DRAW_SECONDS * 1000, pickMs: Math.max(0.03, this.timeScale) * PICK_SECONDS * 1000 } : {};
    const game = new Engine({ players, view, words: this.words, scoring: this.scoring, level: this.level, rounds: this.rounds, stack: this.stack, blinds: this.blinds, poolRules: this.poolRules, ones: this.ones, ...doodle, ...(this.kind === 'doodle' && { laps: this.laps }) });
    this.game = game;
    this.status = 'playing';
    game.on((type, data) => this.onGameEvent(game, type, data));
    for (const x of this.humans) {
      if (!x.conn) continue;
      x.known = new Map();
      this.sendGame(x);
    }
    // Anyone dealt in while offline gets the in-game reconnect grace.
    for (const s of seated) if (s.kind === 'human' && !s.conn) this.disconnected(s);
    this.broadcastRoom();
    game.run().then(
      () => this.finish(game),
      (e) => {
        if (!(e instanceof GameAborted)) {
          console.error(`[room ${this.code}]`, e);
          this.system('The game hit an error and was stopped. Sorry!');
        }
        this.finish(game);
      },
    );
  }

  // Host-only: abandon the running game and return everyone to the lobby.
  stop(m) {
    if (!this.isHost(m) || this.status !== 'playing') return;
    this.system(`${m.name} ended the game.`);
    this.game.abort();
    // Unblock a decision the engine is waiting on so it notices the abort.
    for (const x of this.members) if (x.pending) this.delegate(x);
  }

  finish(game) {
    if (this.game !== game) return;
    this.game = null;
    this.status = 'lobby';
    this.waitingFor = null;
    for (const m of this.members) {
      clearTimeout(m.pending?.timer);
      m.pending = null;
      m.seat = -1;
      m.away = false;
    }
    this.members = this.members.filter((m) => !m.left);
    // Spectators who joined mid-game take bots' places for the next one.
    while (this.members.length > MAX_PLAYERS) {
      const bot = this.members.findLast((m) => m.kind === 'bot');
      if (!bot) break;
      this.remove(bot);
    }
    this.fixHost();
    this.broadcast({ type: 'lobby' });
    this.broadcastRoom();
    this.nextReady?.clear();
    this.checkEmpty();
  }

  onGameEvent(game, type, data) {
    if (this.game !== game) return;
    switch (type) {
      case 'state':
        for (const m of this.humans) this.sendState(m);
        break;
      case 'log':
        this.log.push(data);
        if (this.log.length > LOG_KEEP) this.log.shift();
        this.broadcast({ type: 'log', ...data });
        break;
      case 'toast':
        this.broadcast({ type: 'toast', ...data });
        break;
      case 'turn':
        this.broadcast({ type: 'turn', playerId: data.player.id, what: data.what ?? null });
        break;
      // Doodle: the drawer's pen, passed on as it moves (the snapshots carry the whole drawing).
      case 'strokes':
        this.broadcast({ type: 'doodle', ops: data.ops, seq: data.seq, by: data.by });
        break;
      // Call Bridge, Judgement and Least Count: a round's scores.
      case 'round':
        this.broadcast({ type: 'round', round: data.round, results: data.results, caller: data.caller ?? null, caught: data.caught ?? false });
        break;
      case 'gameover': {
        const w = data.winner;
        if (['callbridge', 'judgement', 'bingo', 'wordle', 'pool', 'sudoku', 'leastcount', 'poker', 'bluff', 'literature', 'doodle', 'liarsdice'].includes(game.kind)) {
          this.broadcast({ type: 'gameover', winnerId: w.id, winnerIds: data.winners.map((p) => p.id) });
          break;
        }
        const sets = new Set(w.piles.filter(R.isComplete).map((p) => p.color)).size;
        this.broadcast({ type: 'gameover', winnerId: w.id, stats: `Finished on turn ${game.state.turn} with ${sets} complete sets.` });
        break;
      }
    }
  }

  viewerFor(m) {
    return m.seat >= 0 ? this.viewers[m.seat] : this.spectator;
  }

  // `gameNo` lets a reconnecting client keep its table; `reqId` is the decision
  // still waiting on this player, so the client can drop a stale prompt.
  sendGame(m) {
    const seats = this.members.filter((x) => x.seat >= 0).sort((a, b) => a.seat - b.seat);
    m.conn?.send({ type: 'game', kind: this.kind, gameNo: this.gameNo, you: m.seat, reqId: m.pending?.id ?? null, seats: seats.map((s) => ({ id: s.id, name: s.name })) });
  }

  sendState(m) {
    if (!m.conn || !this.game) return;
    m.conn.send({ type: 'state', ...this.viewerFor(m).snapshot(this.game, m.known) });
  }

  // A seated player can cut a showdown short. The hand still waits for everyone
  // who was asked, or for the engine's timer, whichever comes first.
  armNext(member, hand, fn) {
    (this.nextReady ??= new Map()).set(member, { hand, fn });
    member.conn?.send({ type: 'nexthand', hand });
  }

  readyNext(member, hand) {
    const cur = this.nextReady?.get(member);
    if (!cur || !Number.isInteger(hand) || cur.hand !== hand) return;
    this.nextReady.delete(member);
    cur.fn();
  }

  // ---------- remote decisions ----------

  ask(m, kind, args, fallback, parse) {
    if (m.away || this.status !== 'playing') return fallback();
    return new Promise((resolve) => {
      const ms = TIMEOUTS[kind] * 1000;
      const req = { id: ++this.reqSeq, kind, args, parse, resolve, fallback, deadline: Date.now() + ms };
      req.timer = setTimeout(() => {
        if (m.pending !== req) return;
        // A slow answer to a side prompt is covered once; a missed turn, or two
        // misses in a row, means they've stepped away.
        const lapse = LAPSES[kind];
        if (kind === 'turn' || ++m.misses >= 2) {
          m.away = true;
          this.system(lapse ? lapse.away(m.name) : `${m.name} ran out of time — a bot is playing for them until they’re back.`);
        } else if (!lapse) {
          m.conn?.send({ type: 'toast', text: 'Time’s up — the bot answered that one for you.', kind: 'warn' });
        }
        this.delegate(m);
        this.broadcastRoom();
      }, ms);
      m.pending = req;
      this.sendState(m);
      this.sendRequest(m);
      if (TOGETHER.has(kind)) {
        m.conn?.send(this.waitingMessage(m));
        return;
      }
      this.waitingFor = { playerId: m.seat, kind, deadline: req.deadline };
      this.broadcast(this.waitingMessage());
    });
  }

  // Shows everyone else a decision `m` isn't really being asked: the same status and
  // clock as a real one, for about as long as a person takes to answer.
  async pretend(m, kind) {
    if (m.away || this.status !== 'playing') return m.ai.passJustSayNo?.();
    const send = (msg) => {
      for (const x of this.humans) if (x !== m) x.conn?.send(msg);
    };
    send({ type: 'waiting', playerId: m.seat, kind, remaining: TIMEOUTS[kind] * 1000 });
    await sleep((1500 + Math.random() * 2500) * this.timeScale);
    send(this.waitingMessage());
  }

  sendRequest(m) {
    const req = m.pending;
    m.conn?.send({ type: 'request', reqId: req.id, kind: req.kind, args: req.args, remaining: req.deadline - Date.now() });
  }

  // m: who it's for; while everyone decides at once, each sees their own decision.
  waitingMessage(m = null) {
    const own = m?.pending && TOGETHER.has(m.pending.kind) ? m.pending : null;
    const w = own ? { playerId: m.seat, kind: own.kind, deadline: own.deadline } : this.waitingFor;
    return w ? { type: 'waiting', playerId: w.playerId, kind: w.kind, remaining: w.deadline - Date.now() } : { type: 'waiting', playerId: null };
  }

  respond(m, reqId, value) {
    const req = m.pending;
    if (!req || req.id !== reqId) return;
    m.misses = 0;
    let parsed;
    try {
      parsed = req.parse(value);
    } catch {
      parsed = null;
    }
    this.settle(m, req, parsed);
  }

  settle(m, req, value) {
    clearTimeout(req.timer);
    m.pending = null;
    if (TOGETHER.has(req.kind)) m.conn?.send(this.waitingMessage(m));
    else {
      this.waitingFor = null;
      this.broadcast(this.waitingMessage());
    }
    req.resolve(value);
  }

  // The engine no longer needs this answer (a Wordle word is over): close the prompt
  // without anyone answering it.
  withdraw(m, kind) {
    const req = m.pending;
    if (!req || req.kind !== kind) return;
    m.conn?.send({ type: 'cancel', reqId: req.id });
    this.settle(m, req, null);
  }

  // Let the bot answer whatever this player is being asked.
  delegate(m) {
    const req = m.pending;
    if (!req) return;
    m.conn?.send({ type: 'cancel', reqId: req.id });
    this.settle(m, req, req.fallback());
  }

  broadcast(msg) {
    for (const m of this.humans) m.conn?.send(msg);
  }

  broadcastRoom() {
    const room = {
      code: this.code,
      hostId: this.hostId,
      status: this.status,
      game: this.kind,
      words: this.words,
      scoring: this.scoring,
      level: this.level,
      rounds: this.rounds,
      laps: this.laps,
      ones: this.ones,
      stack: this.stack,
      blinds: this.blinds,
      max: maxFor(this.kind, this.poolRules),
      poolRules: this.poolRules,
      // How many of the members would play if the game started now.
      seats: this.seatCount(),
      members: this.members.map((m) => ({
        id: m.id,
        name: m.name,
        kind: m.kind,
        connected: m.kind === 'bot' || !!m.conn,
        away: m.away,
        left: m.left,
        seat: m.seat,
        voice: m.voice ?? null,
      })),
    };
    this.broadcast({ type: 'room', room });
  }
}

// Engine controller for a human seat; translates between real card ids and the
// aliases that player's client knows.
class SeatController {
  constructor(room, member) {
    this.room = room;
    this.m = member;
  }

  get viewer() {
    return this.room.viewers[this.m.seat];
  }

  ids(value) {
    return Array.isArray(value) ? value.slice(0, 120).map((a) => this.viewer.real(a)) : null;
  }

  chooseTurnAction(game, me) {
    return this.room.ask(this.m, 'turn', {}, () => this.m.ai.chooseTurnAction(game, me), (v) => this.action(v));
  }

  choosePayment(game, me, amount, creditor, reason) {
    return this.room.ask(this.m, 'payment', { amount, creditorId: creditor.id, reason }, () => this.m.ai.choosePayment(game, me, amount), (v) => this.ids(v));
  }

  chooseJustSayNo(game, me, ctx) {
    const v = this.viewer;
    const args = {
      kind: ctx.kind,
      amount: ctx.amount ?? null,
      color: ctx.color ?? null,
      blocking: ctx.blocking,
      actorId: ctx.actor.id,
      targetId: ctx.target.id,
      card: v.visible(ctx.card),
      targetCard: v.visible(ctx.targetCard),
      giveCard: v.visible(ctx.giveCard),
      pileId: ctx.pile ? ctx.pile.id : null,
    };
    return this.room.ask(this.m, 'justsayno', args, () => this.m.ai.chooseJustSayNo(game, me, ctx), (x) => x === true);
  }

  // No Just Say No to play, so nothing to ask; the others still see them respond.
  passJustSayNo() {
    return this.room.pretend(this.m, 'justsayno');
  }

  chooseDiscards(game, me, count) {
    return this.room.ask(this.m, 'discard', { count }, () => this.m.ai.chooseDiscards(game, me, count), (v) => this.ids(v));
  }

  // Call Bridge and Judgement. The engine checks the answers and has the bot decide if they won't do.
  chooseTrump(game, me) {
    return this.room.ask(this.m, 'trump', {}, () => this.m.ai.chooseTrump(game, me), (v) => (typeof v === 'string' ? v : null));
  }

  chooseBid(game, me, range) {
    return this.room.ask(this.m, 'bid', range, () => this.m.ai.chooseBid(game, me, range), (v) => (Number.isInteger(v) ? v : null));
  }

  choosePlay(game, me) {
    return this.room.ask(this.m, 'play', {}, () => this.m.ai.choosePlay(game, me), (v) => this.viewer.real(v));
  }

  // Bingo. The engine checks the call and has the bot decide if it won't do.
  arrangeGrid(game, me, args) {
    return this.room.ask(this.m, 'arrange', args, () => this.m.ai.arrangeGrid(game, me, args), (v) => (validGrid(v) ? v : null));
  }

  chooseCall(game, me) {
    return this.room.ask(this.m, 'call', {}, () => this.m.ai.chooseCall(game, me), (v) => (Number.isInteger(v) ? v : null));
  }

  // Wordle. The engine checks the word; a non-word counts as a miss.
  chooseGuess(game, me) {
    return this.room.ask(this.m, 'guess', { round: game.state.round }, () => this.m.ai.chooseGuess(game, me), (v) => (typeof v === 'string' ? v.slice(0, 5) : null));
  }

  // Pool. The engine checks the shot and the cue ball's place. Out of time, or away, no
  // bot shoots for them: the answer is { timeout: true }, a foul that passes the turn
  // with ball in hand.
  chooseShot(game, me, args) {
    const num = (x) => (typeof x === 'number' ? x : NaN);
    const parse = (v) => (v && typeof v === 'object' ? { dx: num(v.dx), dy: num(v.dy), power: num(v.power), spin: v.spin ? { x: num(v.spin.x), y: num(v.spin.y) } : null, cue: v.cue ? { x: num(v.cue.x), y: num(v.cue.y) } : null } : null);
    // Away, the turn passes after a moment, as long as a bot would take to shoot (so two
    // players both away don't pass it back and forth at once).
    const lapse = async () => {
      if (this.m.away) await sleep(Math.max(50, 3000 * this.room.timeScale));
      return { timeout: true };
    };
    return this.room.ask(this.m, 'shot', args, lapse, parse);
  }

  stopGuess() {
    this.room.withdraw(this.m, 'guess');
  }

  // Doodle. The drawer picks a word (an index into the choices); the drawing itself comes
  // in through drawDoodle. Someone away or offline has a bot draw for them, and a bot can
  // only draw the words it knows.
  get needsDoodle() {
    return this.m.away || !this.m.conn;
  }

  chooseWord(game, me, choices) {
    return this.room.ask(this.m, 'word', { choices }, () => this.m.ai.chooseWord(game, me, choices), (v) => (Number.isInteger(v) ? v : null));
  }

  stopWord() {
    this.room.withdraw(this.m, 'word');
  }

  drawWord(game, me, ctx) {
    if (this.m.away || !this.m.conn) return this.m.ai.drawWord(game, me, ctx);
    return null;
  }

  chooseAnswer(game, me) {
    return this.room.ask(this.m, 'answer', { turn: game.state.turn }, () => this.m.ai.chooseAnswer(game, me), (v) => (typeof v === 'string' ? v.slice(0, 40) : null));
  }

  stopAnswer() {
    this.room.withdraw(this.m, 'answer');
  }

  // Least Count: Show, or a throw and a card to take (the deck, or one just thrown). The
  // engine checks it and has the bot play if it won't do.
  chooseThrow(game, me) {
    const v = this.viewer;
    const parse = (x) => {
      if (!x || typeof x !== 'object') return null;
      if (x.show === true) return { show: true };
      const ids = Array.isArray(x.throw) ? x.throw.slice(0, 13).map((a) => v.real(a)) : null;
      return { throw: ids, take: x.take === 'deck' ? 'deck' : v.real(x.take) };
    };
    return this.room.ask(this.m, 'throw', {}, () => this.m.ai.chooseThrow(game, me), parse);
  }

  // Bluff. The engine checks the cards, and the call, and has the bot play if they won't do.
  layCards(game, me) {
    const v = this.viewer;
    const parse = (x) => (x && Array.isArray(x.cards) ? { cards: x.cards.slice(0, 4).map((a) => v.real(a)) } : null);
    return this.room.ask(this.m, 'lay', {}, () => this.m.ai.layCards(game, me), parse);
  }

  callBluff(game, me) {
    return this.room.ask(this.m, 'doubt', {}, () => this.m.ai.callBluff(game, me), (v) => (typeof v === 'boolean' ? v : null));
  }

  // Liar's dice: a bid or a call. The engine checks it and has the bot play if it won't do.
  chooseDiceBid(game, me) {
    const parse = (v) => {
      if (!v || typeof v !== 'object') return null;
      if (v.liar === true) return { liar: true };
      const b = v.bid;
      return b && typeof b === 'object' && Number.isInteger(b.qty) && Number.isInteger(b.face) ? { bid: { qty: b.qty, face: b.face } } : null;
    };
    return this.room.ask(this.m, 'dicebid', {}, () => this.m.ai.chooseDiceBid(game, me), parse);
  }

  // Literature. The engine checks the question or the claim, and the seat.
  chooseLiterature(game, me) {
    const parse = (v) => {
      if (!v || typeof v !== 'object') return null;
      if (v.type === 'ask') return { type: 'ask', target: Number.isInteger(v.target) ? v.target : null, suit: typeof v.suit === 'string' ? v.suit : '', rank: Number.isInteger(v.rank) ? v.rank : null };
      if (v.type === 'claim' && v.holders && typeof v.holders === 'object') {
        const holders = {};
        for (const [key, id] of Object.entries(v.holders).slice(0, 8)) if (typeof key === 'string' && Number.isInteger(id)) holders[key] = id;
        return { type: 'claim', half: typeof v.half === 'string' ? v.half : '', holders };
      }
      if (v.type === 'pass') return { type: 'pass' };
      return null;
    };
    return this.room.ask(this.m, 'lit', {}, () => this.m.ai.chooseLiterature(game, me), parse);
  }

  chooseSeat(game, me, ids) {
    return this.room.ask(this.m, 'seat', { ids }, () => this.m.ai.chooseSeat(game, me, ids), (v) => (Number.isInteger(v) ? v : null));
  }

  // Poker. The engine checks the action and has the bot play if it won't do.
  chooseAction(game, me) {
    const parse = (v) => {
      if (!v || typeof v !== 'object') return null;
      const action = typeof v.action === 'string' ? v.action : '';
      return Number.isInteger(v.to) ? { action, to: v.to } : { action };
    };
    return this.room.ask(this.m, 'act', {}, () => this.m.ai.chooseAction(game, me), parse);
  }

  // Showdown. Resolves when this player taps Next hand. Absent when they're away,
  // so a dropped connection doesn't hold the table past the timer.
  handOver(game) {
    if (!this.m.conn || this.m.away || this.m.left) return null;
    const hand = game.state.hand;
    return new Promise((resolve) => this.room.armNext(this.m, hand, resolve));
  }

  // Sudoku: a number for a cell. The engine checks it against the answer.
  chooseMove(game, me) {
    const int = (x) => (Number.isInteger(x) ? x : null);
    return this.room.ask(this.m, 'cell', {}, () => this.m.ai.chooseMove(game, me), (v) => (v && typeof v === 'object' ? { cell: int(v.cell), digit: int(v.digit) } : null));
  }

  stopMove() {
    this.room.withdraw(this.m, 'cell');
  }

  // Rebuild a client's action from known fields only; the engine validates the rest.
  action(v) {
    if (!v || typeof v !== 'object' || !ACTION_KINDS.has(v.kind)) return { kind: 'end' };
    const real = (a) => this.viewer.real(a);
    const a = { kind: v.kind };
    if (v.cardId != null) a.cardId = real(v.cardId);
    if (typeof v.color === 'string') a.color = v.color;
    if (Number.isInteger(v.targetId)) a.targetId = v.targetId;
    if (Number.isInteger(v.pileId)) a.pileId = v.pileId;
    if (v.targetCardId != null) a.targetCardId = real(v.targetCardId);
    if (v.myCardId != null) a.myCardId = real(v.myCardId);
    if (Array.isArray(v.doubles)) a.doubles = v.doubles.slice(0, 2).map(real);
    return a;
  }
}
