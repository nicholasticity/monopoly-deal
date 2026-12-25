// Sound effects, synthesised with the Web Audio API so there are no files to load.
// Browsers only allow audio after the first tap or key press, so the audio context
// starts then.
const KEY = 'md-muted';
const note = (midi) => 440 * 2 ** ((midi - 69) / 12);
// How close two of the same effect may come (s): pool's clicks can come thick and fast.
const GAPS = { clack: 0.02, cushion: 0.03, pocket: 0.08 };

// Sample-built sounds (pool): each adds into d, at sr samples a second, from `at` (s).
// pulse: the push of a hit lasting T (s) as it reaches the ear, the rate of change of
// a half-sine shove: one sharp up-and-down, the shorter the brighter.
function pulse(d, sr, at, T, amp) {
  const i0 = Math.round(at * sr);
  const n = Math.max(2, Math.round(T * sr));
  for (let i = 0; i < n && i0 + i < d.length; i++) d[i0 + i] += amp * Math.cos((Math.PI * i) / n);
}
// grit: a dry crackle (differenced noise, so only highs) dying away over tau.
function grit(d, sr, at, tau, amp) {
  const i0 = Math.round(at * sr);
  let last = 0;
  for (let i = 0; i0 + i < d.length && i < tau * sr * 6; i++) {
    const r = Math.random() * 2 - 1;
    d[i0 + i] += amp * (r - last) * Math.exp(-i / (tau * sr));
    last = r;
  }
}
// rumble: a low, soft noise (averaged over `smooth` samples) dying away over tau, with
// an optional fade-in (s): thuds, and a ball rolling away.
function rumble(d, sr, at, tau, amp, smooth = 6, rise = 0) {
  const i0 = Math.round(at * sr);
  const buf = new Float32Array(smooth);
  let sum = 0;
  for (let i = 0; i0 + i < d.length && i < tau * sr * 6; i++) {
    const r = Math.random() * 2 - 1;
    sum += r - buf[i % smooth];
    buf[i % smooth] = r;
    const fade = rise ? Math.min(1, i / (rise * sr)) : 1;
    d[i0 + i] += ((amp * sum) / Math.sqrt(smooth)) * Math.exp(-i / (tau * sr)) * fade;
  }
}

// Each effect schedules its notes from time t; n is how many cards it is for.
const EFFECTS = {
  // Cards sliding off the deck.
  draw: (s, t, n) => {
    for (let i = 0; i < Math.min(n, 5); i++) s.noise(t + i * 0.07, { dur: 0.13, gain: 0.22, freq: 1500, to: 4500, q: 0.8 });
  },
  // A card laid on the felt.
  place: (s, t) => {
    s.noise(t, { dur: 0.08, gain: 0.4, type: 'lowpass', freq: 1000, to: 300 });
    s.tone(t, 150, { dur: 0.09, gain: 0.12, to: 90 });
  },
  // An action card held up for everyone to see.
  play: (s, t) => s.noise(t, { dur: 0.24, gain: 0.2, freq: 700, to: 3200, q: 1.2, attack: 0.06 }),
  // Money into a bank.
  coin: (s, t, n) => {
    for (let i = 0; i < Math.min(n, 3); i++) {
      const u = t + i * 0.09;
      s.tone(u, note(95), { type: 'triangle', dur: 0.1, gain: 0.1 });
      s.tone(u + 0.05, note(100), { type: 'triangle', dur: 0.4, gain: 0.1 });
    }
  },
  // A property changing hands.
  steal: (s, t) => {
    s.noise(t, { dur: 0.26, gain: 0.22, freq: 3500, to: 700, q: 1.5 });
    s.tone(t + 0.02, 700, { type: 'triangle', dur: 0.26, gain: 0.08, to: 350 });
  },
  // Rent, Debt Collector or a birthday: the till rings.
  charge: (s, t) => {
    s.noise(t, { dur: 0.05, gain: 0.25, type: 'highpass', freq: 2500 });
    s.tone(t + 0.05, note(84), { type: 'triangle', dur: 0.5, gain: 0.12 });
    s.tone(t + 0.05, note(91), { dur: 0.7, gain: 0.08 });
    s.tone(t + 0.14, note(96), { dur: 0.6, gain: 0.06 });
  },
  // Just Say No: a two-part buzzer.
  no: (s, t) => {
    s.tone(t, 196, { type: 'square', dur: 0.16, gain: 0.07, to: 180 });
    s.tone(t + 0.19, 165, { type: 'square', dur: 0.32, gain: 0.07, to: 140 });
  },
  // Your turn: ding-dong.
  turn: (s, t) => {
    s.tone(t, note(81), { dur: 0.6, gain: 0.16 });
    s.tone(t + 0.16, note(88), { dur: 0.9, gain: 0.16 });
    s.tone(t + 0.16, note(100), { type: 'triangle', dur: 0.4, gain: 0.03 });
  },
  // A set completed: a rising sparkle.
  set: (s, t) => {
    [72, 76, 79, 84, 88].forEach((m, i) => s.tone(t + i * 0.06, note(m), { type: 'triangle', dur: 0.4, gain: 0.1 }));
  },
  // Wordle: a guess's squares turning over, one after another.
  flip: (s, t) => {
    for (let i = 0; i < 5; i++) s.noise(t + i * 0.12, { dur: 0.07, gain: 0.2, type: 'bandpass', freq: 1700, to: 800, q: 1.2 });
  },
  // Pool. Each is passed how hard (v, m/s). Pool balls are solid phenolic resin: two
  // touch for only about a quarter of a millisecond and ring far too high to hear, so
  // a knock is almost nothing but that pressure pulse, a hard, dry click with no ring
  // (any tone at all is what makes a ball sound hollow), and a faint echo off the
  // table. Each is built sample by sample (see pulse).
  // Two balls knocking together: harder is louder, and a shorter, brighter pulse.
  clack: (s, t, v = 1) => {
    const k = Math.min(1, Math.max(0.03, v / 4));
    s.pcm(t, 0.03, (d, sr) => {
      pulse(d, sr, 0, 0.00038 - 0.00018 * k, 1);
      grit(d, sr, 0, 0.0012, 0.22);
      // The table under the balls, and the room: soft, late copies.
      pulse(d, sr, 0.0065, 0.0009, 0.22);
      pulse(d, sr, 0.0135, 0.0014, 0.1);
    }, 0.12 + 0.75 * k);
  },
  // The cue's leather tip on the cue ball: the same click, softened by the leather.
  cue: (s, t, v = 1) => {
    const k = Math.min(1, Math.max(0.05, v / 6));
    s.pcm(t, 0.03, (d, sr) => {
      pulse(d, sr, 0, 0.0011 - 0.0004 * k, 1);
      grit(d, sr, 0, 0.002, 0.12);
      pulse(d, sr, 0.007, 0.0016, 0.15);
    }, 0.12 + 0.4 * k);
  },
  // A ball into a cushion. A good cushion is quiet: the ball sinks into cloth-covered
  // rubber for a few milliseconds, so it's a soft, muffled "tup", far gentler than two
  // balls meeting and with no boom (a loud thud or a hollow knock is what players hear
  // from a worn or loose rail). Only a hard hit adds a faint, dry tap from the wooden
  // rail behind the rubber, and a brush of the cloth.
  cushion: (s, t, v = 1) => {
    const k = Math.min(1, Math.max(0.05, v / 3.5));
    s.pcm(t, 0.03, (d, sr) => {
      // The rubber taking the ball: a rounded push, quicker when hit harder.
      pulse(d, sr, 0, 0.0016 - 0.0006 * k, 1);
      // The cloth at the moment of contact.
      grit(d, sr, 0, 0.0008, 0.05 + 0.08 * k);
      // The wooden rail, just after.
      pulse(d, sr, 0.0012, 0.0005, 0.25 * k * k);
    }, 0.06 + 0.32 * k);
  },
  // A ball dropping: a knock on the pocket's lip, a soft thud into the pocket, and the
  // ball rolling off down the return, knocking the balls already there.
  pocket: (s, t, v = 1) => {
    const k = Math.min(1, Math.max(0.2, v / 3));
    s.pcm(t, 0.7, (d, sr) => {
      pulse(d, sr, 0, 0.0009, 0.5 * k);
      pulse(d, sr, 0.04, 0.004, 0.9);
      rumble(d, sr, 0.04, 0.02, 0.5, 8);
      rumble(d, sr, 0.12, 0.5, 0.06, 24, 0.12);
      pulse(d, sr, 0.42, 0.0005, 0.22);
      grit(d, sr, 0.42, 0.001, 0.06);
      pulse(d, sr, 0.55, 0.0005, 0.12);
    }, 0.35 + 0.35 * k);
  },
  // Liar's dice: dice rattling in their cups, then tipping out.
  roll: (s, t) => {
    for (let i = 0; i < 9; i++) {
      const u = t + i * 0.045 + Math.random() * 0.02;
      s.pcm(u, 0.03, (d, sr) => {
        pulse(d, sr, 0, 0.0006, 1);
        grit(d, sr, 0, 0.0015, 0.2);
      }, 0.18 + Math.random() * 0.14);
    }
  },
  // The discard pile riffled into a new deck.
  shuffle: (s, t) => {
    for (let i = 0; i < 12; i++) s.noise(t + i * 0.032 + Math.random() * 0.01, { dur: 0.03, gain: 0.16, freq: 2800, q: 1.5 });
  },
  win: (s, t) => {
    for (const [m, at, dur] of [[72, 0, 0.16], [76, 0.15, 0.16], [79, 0.3, 0.16], [84, 0.45, 1.1]]) {
      s.tone(t + at, note(m), { type: 'triangle', dur, gain: 0.14 });
      s.tone(t + at, note(m), { type: 'square', dur, gain: 0.025 });
    }
    for (const m of [64, 67, 72]) s.tone(t + 0.45, note(m), { type: 'triangle', dur: 1.2, gain: 0.06 });
  },
  lose: (s, t) => {
    [67, 64, 60].forEach((m, i) => s.tone(t + i * 0.3, note(m), { type: 'triangle', dur: i === 2 ? 0.9 : 0.32, gain: 0.13, to: i === 2 ? note(59) : null }));
  },
};

class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem(KEY) === '1';
    this.lastAt = new Map();
    // No new sound until then (see refresh).
    this.holdUntil = 0;
    // The phone is in its call sound (see setInCall), and the effects started in it.
    this.inCall = false;
    this.callSound = false;
    const unlock = () => {
      if (this.start()?.state !== 'running') return;
      for (const ev of ['pointerdown', 'keydown']) document.removeEventListener(ev, unlock, true);
    };
    const waitForTap = (this.waitForTap = () => {
      for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, unlock, true);
    });
    waitForTap();
    // Phones stop the sound while the page is in the background (iOS calls it
    // "interrupted"). Back in view, start it again, or at the next tap if it won't yet.
    document.addEventListener('visibilitychange', () => {
      const ctx = this.ctx;
      if (document.hidden || !ctx || ctx.state === 'running' || ctx.state === 'closed') return;
      if (this.inCall) this.callSound = true;
      Promise.resolve(ctx.resume())
        .catch(() => {})
        .then(() => ctx.state !== 'running' && waitForTap());
    });
  }

  start() {
    if (!this.ctx && Date.now() < this.holdUntil) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      const ctx = (this.ctx = new AC());
      this.callSound = this.inCall;
      this.out = ctx.createGain();
      this.out.gain.value = 0.6;
      this.out.connect(ctx.destination);
      this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
      if (this.inCall) this.callSound = true;
      this.ctx.resume()?.catch(() => {});
    }
    return this.ctx;
  }

  // Android: whether voice chat holds the microphone, which puts the phone in its call
  // sound. Effects that started (or restarted) meanwhile stay in it until they're
  // restarted (after ms) once it's let go of; effects that were already playing don't.
  setInCall(on, ms = 0) {
    this.inCall = on;
    if (!on && this.callSound) this.refresh(ms);
  }

  // Android phones play sound that started during a call (voice chat) in call sound,
  // tinny, until it stops for a while. Called once the microphone is let go of: stops the
  // effects and starts them afresh after ms, once the phone has closed the old sound.
  refresh(ms) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.ctx = null;
    this.callSound = false;
    ctx.close().catch(() => {});
    this.holdUntil = Date.now() + ms;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      if (!this.ctx && this.start()?.state !== 'running') this.waitForTap();
    }, ms + 50);
  }

  setMuted(muted) {
    this.muted = muted;
    localStorage.setItem(KEY, muted ? '1' : '0');
  }

  // Plays a named effect; repeats of the same one a few milliseconds apart are dropped.
  play(name, n = 1) {
    const ctx = this.ctx;
    if (this.muted || !ctx || ctx.state !== 'running' || !EFFECTS[name]) return;
    const now = ctx.currentTime;
    if (now - (this.lastAt.get(name) ?? -1) < (GAPS[name] ?? 0.04)) return;
    this.lastAt.set(name, now);
    EFFECTS[name](this, now + 0.01, n);
  }

  envelope(t, gain, attack, dur) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.out);
    return g;
  }

  // A sound built sample by sample: fill(data, sampleRate) writes dur seconds of it.
  pcm(t, dur, fill, gain = 0.5) {
    const ctx = this.ctx;
    const buf = ctx.createBuffer(1, Math.ceil(dur * ctx.sampleRate), ctx.sampleRate);
    fill(buf.getChannelData(0), ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.out);
    src.start(t);
  }

  // A pitched note, optionally sliding to another pitch.
  tone(t, freq, { type = 'sine', dur = 0.2, gain = 0.2, attack = 0.005, to = null } = {}) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    osc.connect(this.envelope(t, gain, attack, dur));
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  // Filtered noise, optionally sweeping the filter: swishes, thumps and riffles.
  noise(t, { dur = 0.1, gain = 0.2, type = 'bandpass', freq = 2000, to = null, q = 1, attack = 0.004 } = {}) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, t);
    if (to) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    src.connect(filter);
    filter.connect(this.envelope(t, gain, attack, dur));
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}

export const sound = new Sound();

const held = (z) => z.zone === 'hand' || z.zone === 'ohand';

// Sounds for the cards that changed zone in one layout of the table, and for sets
// that were just completed.
export function cueMoves(moves, completed) {
  const counts = new Map();
  for (const { from, to } of moves) {
    const other = from.playerId !== to.playerId;
    let cue = null;
    if (from.zone === 'deck' && held(to)) cue = 'draw';
    else if (to.zone === 'showcase') cue = 'play';
    else if (to.zone === 'bank') cue = held(from) || other ? 'coin' : null;
    else if (to.zone === 'pile') cue = other && (from.zone === 'pile' || from.zone === 'bank') ? 'steal' : 'place';
    else if (to.zone === 'discard' && held(from)) cue = 'place';
    if (cue) counts.set(cue, (counts.get(cue) ?? 0) + 1);
  }
  for (const [cue, n] of counts) sound.play(cue, n);
  if (completed) sound.play('set');
}

// Sounds for game events, read from their log lines (the same solo and online).
export function cueLog(text, kind) {
  if (/shuffled into a new deck| the den\.$/.test(text)) sound.play('shuffle');
  // Liar's dice: the dice rolled, a bid, a call and a die lost.
  else if (/: everyone rolls\./.test(text)) sound.play('roll');
  else if (/ calls? liar on /.test(text)) sound.play('no');
  else if (/ loses? a die\.$/.test(text)) sound.play('steal');
  else if (/ bids? \d+ \w+\.$/.test(text)) sound.play('place');
  // Bingo: a finished line, and each number called.
  else if (kind === 'line') sound.play('set');
  else if (kind !== 'action') return;
  else if (/ calls? \d+\.$/.test(text)) sound.play('place');
  else if (/ as trumps\.$/.test(text)) sound.play('set');
  else if (/Just Say No/.test(text)) sound.play('no');
  else if (/ rent |Birthday|Debt Collector/.test(text)) sound.play('charge');
}

// The same for Call Bridge and Judgement: dealing, playing to the trick and taking it.
// Hold'em uses the same card zones: off the deck, into a muck, and home to shuffle.
export function cuePoker(moves) {
  let draw = 0;
  let home = 0;
  let muck = 0;
  for (const { from, to } of moves) {
    if (!from || !to) continue;
    if (from.zone === 'deck' && (to.zone === 'hand' || to.zone === 'ohand' || to.zone === 'board')) draw++;
    else if (to.zone === 'deck' && from.zone !== 'deck') home++;
    else if (to.zone === 'muck') muck++;
  }
  if (draw) sound.play('draw', draw);
  if (muck) sound.play('place', muck);
  if (home) sound.play('shuffle');
}

export function cueTricks(moves) {
  const counts = new Map();
  let taken = false;
  for (const { from, to } of moves) {
    if (from.zone === 'deck' && held(to)) counts.set('draw', (counts.get('draw') ?? 0) + 1);
    else if (to.zone === 'trick') counts.set('place', 1);
    else if (to.zone === 'won' && from.zone === 'trick') taken = true;
  }
  for (const [cue, n] of counts) sound.play(cue, n);
  if (taken) sound.play('play');
}
