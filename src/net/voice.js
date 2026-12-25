// Voice chat for online rooms. Everyone in voice sends their microphone straight to
// everyone else in it (WebRTC); the room server only passes the connection offers
// along. Browsers allow the microphone on https pages and on localhost only.
// Two players whose networks won't let their phones reach each other (some mobile and
// office networks) hear each other through the room server instead (see relay-audio.js),
// a little later, until a direct connection works.
import { RATE, WORKLET, encode, decode, packOut, unpackIn } from './relay-audio.js';

const TALKING_LEVEL = 0.02; // loudness (RMS of the waveform) that counts as talking
const TALKING_HOLD_MS = 350; // keeps the light on through short pauses
const GATHER_MS = 2500; // longest wait for network routes before sending an offer
const REDIAL_MS = [2000, 5000, 10000]; // waits before calling again after a failure
// How long two players get to connect directly before their voices go through the room
// server instead, and the sound held back on arrival to smooth out the network.
const RELAY_AFTER_MS = 5000;
const RELAY_BUFFER_S = 0.1;
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };

// Android switches the whole phone to its phone-call sound while a page holds the
// microphone: mono and tuned for speech (on Bluetooth earbuds, their call channel), so
// music sounds tinny. Sound that was already playing goes back to normal the moment the
// microphone is let go of, but sound that started in that mode keeps it until it has
// been stopped for a few seconds. So there the game lets go of the microphone whenever
// it isn't needed (also while muted), and restarts only the sound that started during
// the call, once the old call sound has closed (CALL_SOUND_CLOSE_MS: Chrome closes an
// unused sound path 5 s after it was last used, and hands it to new sound till then).
export const callSoundMode = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent ?? '');
export const CALL_SOUND_CLOSE_MS = 7000;

export const voiceSupported = () => !!(window.isSecureContext && navigator.mediaDevices?.getUserMedia && window.RTCPeerConnection);

// Resolves once the connection has found its network routes (or after GATHER_MS), so
// each offer and answer goes out as one message with every route in it.
function gathered(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => pc.iceGatheringState === 'complete' && done();
    const timer = setTimeout(done, GATHER_MS);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

// The sender that carries our microphone on a connection.
function audioSender(pc) {
  return pc.getTransceivers().find((t) => !t.stopped && (t.sender.track?.kind === 'audio' || t.receiver.track?.kind === 'audio'))?.sender ?? null;
}

export class VoiceChat {
  // send(type, data) goes to the room server; sendBinary(bytes) carries relayed voice.
  constructor(send, sendBinary = () => {}) {
    this.send = send;
    this.sendBinary = sendBinary;
    // Runs whenever who's in voice, muted or talking changes.
    this.onChange = () => {};
    // A problem worth telling the player about.
    this.onNotice = () => {};
    // The microphone stopped while the page was in the background (phones do that).
    this.onLost = () => {};
    // The microphone was opened, or let go of, on a phone with call sound (see
    // callSoundMode).
    this.onMicTaken = () => {};
    this.onMicReleased = () => {};
    // Mute by letting go of the microphone, not just silencing it.
    this.releaseOnMute = callSoundMode;
    this.micTurn = 0;
    this.iceServers = [];
    this.selfId = null;
    this.members = [];
    this.stream = null;
    this.muted = false;
    this.peers = new Map(); // member id -> { id, sid, pc, audio, meter }
    this.failures = new Map(); // member id -> { n, at }: failed calls in a row, next try
    this.talking = new Set();
    // Through the room server: when each other member was first in voice with us, who we
    // send to that way, our microphone's tap, and the sound we get from each that way.
    this.seen = new Map(); // member id -> time
    this.relayTargets = [];
    this.relayNoted = new Set();
    this.tap = null;
    this.heard = new Map(); // member id -> { next, gain, meter }
    this.unlock = () => this.resume();
  }

  get active() {
    return !!this.stream;
  }

  // Leave voice if the microphone goes away (unplugged, or stopped by the phone).
  watchMic(track) {
    track?.addEventListener('ended', () => {
      if (!this.stream?.getAudioTracks().includes(track)) return;
      const away = document.hidden;
      this.leave();
      if (away) this.onLost();
      else this.onNotice('Your microphone was disconnected, so you left voice chat.');
    });
  }

  // 'off', 'on' or 'muted'.
  get state() {
    return !this.stream ? 'off' : this.muted ? 'muted' : 'on';
  }

  // Asks for the microphone and connects to everyone already in voice. Throws the
  // browser's error (e.g. NotAllowedError) if the microphone can't be used.
  async join() {
    if (this.stream || this.joining) return;
    this.joining = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(MIC);
    } finally {
      this.joining = false;
    }
    if (this.closed) return stream.getTracks().forEach((t) => t.stop());
    this.stream = stream;
    this.muted = false;
    this.watchMic(stream.getAudioTracks()[0]);
    if (callSoundMode) this.onMicTaken();
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.tapModule = null;
    this.selfMeter = this.meter(stream);
    this.timer = setInterval(() => this.listen(), 100);
    // Browsers hold back sound until the page is tapped, which may not have happened
    // yet when voice resumes after a reload; every tap retries.
    document.addEventListener('pointerdown', this.unlock, true);
    this.resume();
    this.announce();
    this.reconcile();
    this.onChange();
  }

  // quiet: don't tell the server (the connection is closing anyway).
  leave(quiet = false) {
    if (!this.stream) return;
    const hadMic = this.stream.getAudioTracks().length > 0;
    this.micTurn++;
    for (const id of [...this.peers.keys()]) this.hangUp(id);
    this.stopTap();
    for (const h of this.heard.values()) h.gain.disconnect();
    this.heard.clear();
    this.seen.clear();
    this.relayTargets = [];
    this.relayNoted.clear();
    for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.muted = false;
    clearInterval(this.timer);
    this.ctx.close();
    document.removeEventListener('pointerdown', this.unlock, true);
    this.talking = new Set();
    this.failures.clear();
    if (!quiet) this.announce();
    this.onChange();
    if (hadMic && callSoundMode) this.onMicReleased();
  }

  close() {
    this.closed = true;
    this.leave(true);
  }

  // Resolves once done. Unmuting may have to ask for the microphone again (see
  // releaseOnMute); if that fails, the mic stays muted and the player is told why.
  async setMuted(muted) {
    const stream = this.stream;
    if (!stream) return;
    const turn = ++this.micTurn;
    if (!muted && this.releaseOnMute && !stream.getAudioTracks().length) {
      let track;
      try {
        [track] = (await navigator.mediaDevices.getUserMedia(MIC)).getAudioTracks();
      } catch (e) {
        if (turn === this.micTurn && this.stream === stream) {
          this.onNotice(e.name === 'NotAllowedError' ? 'Microphone access is blocked. Allow it for this site (see the address bar), then try again.' : `Couldn’t turn your mic back on (${e.message}).`);
        }
        return;
      }
      // Muted again or left voice meanwhile.
      if (turn !== this.micTurn || this.stream !== stream) return track?.stop();
      this.useMic(track);
    }
    this.muted = muted;
    if (muted && this.releaseOnMute) this.dropMic();
    else for (const t of stream.getAudioTracks()) t.enabled = !muted;
    this.announce();
    this.onChange();
  }

  // Sends a fresh microphone track to everyone (after unmuting).
  useMic(track) {
    this.stream.addTrack(track);
    this.watchMic(track);
    if (callSoundMode) this.onMicTaken();
    this.selfMeter = this.meter(new MediaStream([track]));
    for (const peer of this.peers.values()) {
      audioSender(peer.pc)
        ?.replaceTrack(track)
        .catch((e) => console.warn('[voice] couldn’t send the microphone', e));
    }
  }

  // Lets go of the microphone (muting with releaseOnMute); the calls stay up, so we
  // still hear everyone.
  dropMic() {
    const tracks = this.stream.getAudioTracks();
    if (!tracks.length) return;
    for (const peer of this.peers.values()) audioSender(peer.pc)?.replaceTrack(null).catch(() => {});
    for (const t of tracks) {
      this.stream.removeTrack(t);
      t.stop();
    }
    this.selfMeter?.source.disconnect();
    this.selfMeter = null;
    if (callSoundMode) this.onMicReleased();
  }

  announce() {
    this.send('voice', { on: this.active, muted: this.muted });
  }

  // A fresh connection to the server (the first, or after a drop). The server
  // forgot we were in voice and the others hung up, so start over.
  joined(selfId) {
    this.selfId = selfId;
    if (!this.stream) return;
    for (const id of [...this.peers.keys()]) this.hangUp(id);
    this.announce();
  }

  // The room's member list changed.
  update(members) {
    this.members = members;
    this.reconcile();
    this.onChange();
  }

  // Calls whoever newly joined voice and hangs up on whoever left it.
  reconcile() {
    const others = this.stream ? this.members.filter((m) => m.voice && m.id !== this.selfId).map((m) => m.id) : [];
    const inVoice = new Set(others);
    const now = Date.now();
    for (const id of inVoice) if (!this.seen.has(id)) this.seen.set(id, now);
    for (const id of [...this.seen.keys()]) {
      if (inVoice.has(id)) continue;
      this.seen.delete(id);
      this.relayNoted.delete(id);
      this.heard.get(id)?.gain.disconnect();
      this.heard.delete(id);
    }
    for (const id of [...this.peers.keys()]) if (!inVoice.has(id)) this.hangUp(id);
    for (const id of [...this.failures.keys()]) if (!inVoice.has(id)) this.failures.delete(id);
    for (const id of inVoice) {
      const f = this.failures.get(id);
      // Only the lower member id of each pair calls, so two offers never cross.
      if (this.peers.has(id) || id < this.selfId || (f && (f.n > REDIAL_MS.length || now < f.at))) continue;
      this.call(id);
    }
  }

  async call(id) {
    const peer = this.dial(id, Math.random().toString(36).slice(2, 10), true);
    try {
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      await gathered(peer.pc);
      if (this.peers.get(id) === peer) this.send('rtc', { to: id, data: { sid: peer.sid, sdp: peer.pc.localDescription.toJSON() } });
    } catch (e) {
      console.warn('[voice] call failed', e);
      this.failed(peer);
    }
  }

  // An offer or answer from another member, passed on by the server.
  async signal(from, data) {
    const sdp = data?.sdp;
    if (!this.stream || !sdp) return;
    let peer = this.peers.get(from);
    try {
      if (sdp.type === 'offer') {
        this.hangUp(from);
        peer = this.dial(from, data.sid);
        await peer.pc.setRemoteDescription(sdp);
        // Muted (no microphone): still answer as one who sends, so unmuting later can
        // just start sending.
        if (!this.stream.getAudioTracks().length) {
          for (const t of peer.pc.getTransceivers()) {
            if (t.receiver.track?.kind !== 'audio' || t.sender.track || t.stopped) continue;
            t.direction = 'sendrecv';
            t.sender.setStreams?.(this.stream);
          }
        }
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        await gathered(peer.pc);
        if (this.peers.get(from) === peer) this.send('rtc', { to: from, data: { sid: peer.sid, sdp: peer.pc.localDescription.toJSON() } });
      } else if (sdp.type === 'answer' && peer?.sid === data.sid && peer.pc.signalingState === 'have-local-offer') {
        await peer.pc.setRemoteDescription(sdp);
      }
    } catch (e) {
      console.warn('[voice] connection setup failed', e);
      if (peer) this.failed(peer);
    }
  }

  // A connection to one other member: sends our microphone and plays theirs.
  // offering: we're the one calling.
  dial(id, sid, offering = false) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer = { id, sid, pc, audio: new Audio(), meter: null };
    peer.audio.autoplay = true;
    // Some mobile browsers only play elements that are in the page.
    document.body.appendChild(peer.audio);
    const tracks = this.stream.getAudioTracks();
    for (const track of tracks) pc.addTrack(track, this.stream);
    // Muted with the microphone let go of: a place for it, for when we unmute.
    if (!tracks.length && offering) pc.addTransceiver('audio', { direction: 'sendrecv', streams: [this.stream] });
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      if (peer.audio.srcObject === stream) return;
      peer.audio.srcObject = stream;
      peer.audio.play().catch(() => {});
      peer.meter?.source.disconnect();
      peer.meter = this.meter(stream);
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return;
      if (pc.connectionState === 'connected') this.failures.delete(id);
      else if (pc.connectionState === 'failed') this.failed(peer);
    };
    this.peers.set(id, peer);
    return peer;
  }

  hangUp(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    peer.pc.close();
    peer.audio.srcObject = null;
    peer.audio.remove();
    peer.meter?.source.disconnect();
  }

  // A call that couldn't be made, or dropped: try a few more times, then say so.
  failed(peer) {
    if (this.peers.get(peer.id) !== peer) return;
    this.hangUp(peer.id);
    const n = (this.failures.get(peer.id)?.n ?? 0) + 1;
    const wait = REDIAL_MS[n - 1];
    this.failures.set(peer.id, { n, at: Date.now() + (wait ?? 0) });
    if (wait != null) {
      setTimeout(() => this.reconcile(), wait);
    } else if (this.tapFailed) {
      // Nor through the room server (this browser can't): say so.
      const name = this.members.find((m) => m.id === peer.id)?.name ?? 'another player';
      this.onNotice(`Voice chat couldn’t connect to ${name}. One of your networks may be blocking it.`);
    }
  }

  meter(stream) {
    return this.meterOn(this.ctx.createMediaStreamSource(stream));
  }

  meterOn(source) {
    const analyser = this.ctx.createAnalyser();
    // About 90 ms of sound, so each check (every 100 ms) hears nearly all of it.
    analyser.fftSize = 4096;
    source.connect(analyser);
    return { source, analyser, buf: new Float32Array(analyser.fftSize), until: 0 };
  }

  // Who is talking: anyone whose microphone was loud enough a moment ago.
  listen() {
    const now = performance.now();
    const talking = new Set();
    const check = (id, m) => {
      if (!m) return;
      m.analyser.getFloatTimeDomainData(m.buf);
      let sum = 0;
      for (const v of m.buf) sum += v * v;
      if (Math.sqrt(sum / m.buf.length) > TALKING_LEVEL) m.until = now + TALKING_HOLD_MS;
      if (now < m.until) talking.add(id);
    };
    if (!this.muted) check(this.selfId, this.selfMeter);
    for (const [id, peer] of this.peers) check(id, peer.meter);
    for (const [id, h] of this.heard) check(id, h.meter);
    this.updateRelay();
    if (talking.size !== this.talking.size || [...talking].some((id) => !this.talking.has(id))) {
      this.talking = talking;
      this.onChange();
    }
  }

  // ---------- through the room server ----------

  directly(id) {
    return this.peers.get(id)?.pc.connectionState === 'connected';
  }

  // Who we send our voice to through the room server: everyone in voice with us that we
  // still aren't connected to directly a while after they joined.
  updateRelay() {
    if (!this.stream) return;
    const now = Date.now();
    const targets = [...this.seen].filter(([id, at]) => now - at > RELAY_AFTER_MS && !this.directly(id)).map(([id]) => id);
    this.relayTargets = targets;
    for (const id of targets) {
      if (this.relayNoted.has(id)) continue;
      this.relayNoted.add(id);
      const name = this.members.find((m) => m.id === id)?.name ?? 'another player';
      this.onNotice(`Your phone couldn’t reach ${name}’s directly, so voice between you goes through the game’s server, slightly delayed.`, 'info');
    }
    const track = this.stream.getAudioTracks()[0];
    const live = targets.length > 0 && !this.muted && track?.readyState === 'live';
    if (this.tap && (!live || this.tap.track !== track)) this.stopTap();
    if (live && !this.tap) this.startTap(track);
  }

  // Taps the microphone for the room server (see relay-audio.js).
  async startTap(track) {
    const ctx = this.ctx;
    if (this.tapping || this.tapFailed || !ctx) return;
    this.tapping = true;
    try {
      if (!this.tapModule) {
        const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
        this.tapModule = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      }
      await this.tapModule;
      if (this.ctx !== ctx || this.tap || this.stream?.getAudioTracks()[0] !== track || track.readyState !== 'live') return;
      const source = ctx.createMediaStreamSource(new MediaStream([track]));
      const node = new AudioWorkletNode(ctx, 'relay-tap');
      // The tap only runs while it's part of what's played: at no volume.
      const sink = ctx.createGain();
      sink.gain.value = 0;
      source.connect(node);
      node.connect(sink);
      sink.connect(ctx.destination);
      const state = { pred: 0, index: 0 };
      node.port.onmessage = (e) => {
        if (this.relayTargets.length && !this.muted) this.sendBinary(packOut(this.relayTargets, encode(e.data, state)));
      };
      this.tap = { track, source, node, sink };
    } catch (e) {
      console.warn('[voice] can’t send voice through the server', e);
      this.tapFailed = true;
    } finally {
      this.tapping = false;
    }
  }

  stopTap() {
    const tap = this.tap;
    if (!tap) return;
    this.tap = null;
    tap.node.port.onmessage = null;
    tap.source.disconnect();
    tap.node.disconnect();
    tap.sink.disconnect();
  }

  // A piece of someone's voice through the room server: queued to play just after the
  // one before it, a moment behind to ride out the network's ups and downs.
  hear(buf) {
    const msg = unpackIn(buf);
    const ctx = this.ctx;
    if (!msg || !this.stream || !ctx || ctx.state === 'closed') return;
    if (!this.seen.has(msg.from) || this.directly(msg.from)) return;
    const samples = decode(msg.piece);
    if (!samples.length) return;
    let h = this.heard.get(msg.from);
    if (!h) {
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      h = { next: 0, gain, meter: this.meterOn(gain) };
      this.heard.set(msg.from, h);
    }
    const b = ctx.createBuffer(1, samples.length, RATE);
    b.getChannelData(0).set(samples);
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.connect(h.gain);
    const now = ctx.currentTime;
    // Starting, or fallen behind (a gap), or too far ahead (sound piled up): start afresh.
    if (h.next < now + 0.01 || h.next > now + 0.5) h.next = now + RELAY_BUFFER_S;
    src.start(h.next);
    h.next += b.duration;
  }

  // Sound held back until a tap, or stopped while the page was in the background
  // (iOS calls that "interrupted"): start it again.
  resume() {
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => {});
    for (const peer of this.peers.values()) if (peer.audio.srcObject && peer.audio.paused) peer.audio.play().catch(() => {});
  }
}
