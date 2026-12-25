// Voice through the game's own server, for two players whose phones can't reach each
// other directly (some mobile and office networks block it, and there's no relay server
// of the usual kind (TURN) to fall back on). The microphone is taken down to 16 kHz and
// packed with IMA ADPCM (4 bits a sample, about 64 kbit/s), in 60 ms pieces that each
// carry what they need to be unpacked on their own, so a lost piece is only a short gap.
export const RATE = 16000;
export const CHUNK = 960; // samples per piece: 60 ms

const STEPS = new Int16Array([
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
]);
const INDEX = [-1, -1, -1, -1, 2, 4, 6, 8, -1, -1, -1, -1, 2, 4, 6, 8];
const HEAD = 3; // bytes before the samples: the predictor (int16) and step index

// Packs float samples (-1..1) into a piece, carrying on from state ({ pred, index }).
export function encode(samples, state) {
  const out = new Uint8Array(HEAD + Math.ceil(samples.length / 2));
  const view = new DataView(out.buffer);
  view.setInt16(0, state.pred, true);
  out[2] = state.index;
  let { pred, index } = state;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767)));
    const step = STEPS[index];
    let diff = s - pred;
    let code = 0;
    if (diff < 0) {
      code = 8;
      diff = -diff;
    }
    let delta = step >> 3;
    if (diff >= step) { code |= 4; diff -= step; delta += step; }
    if (diff >= step >> 1) { code |= 2; diff -= step >> 1; delta += step >> 1; }
    if (diff >= step >> 2) { code |= 1; delta += step >> 2; }
    pred = Math.max(-32768, Math.min(32767, code & 8 ? pred - delta : pred + delta));
    index = Math.max(0, Math.min(88, index + INDEX[code]));
    if (i & 1) out[HEAD + (i >> 1)] |= code << 4;
    else out[HEAD + (i >> 1)] = code;
  }
  state.pred = pred;
  state.index = index;
  return out;
}

// Unpacks a piece into float samples.
export function decode(bytes) {
  if (bytes.length < HEAD) return new Float32Array(0);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pred = view.getInt16(0, true);
  let index = Math.min(88, bytes[2]);
  const n = (bytes.length - HEAD) * 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const b = bytes[HEAD + (i >> 1)];
    const code = i & 1 ? b >> 4 : b & 15;
    const step = STEPS[index];
    let delta = step >> 3;
    if (code & 4) delta += step;
    if (code & 2) delta += step >> 1;
    if (code & 1) delta += step >> 2;
    pred = Math.max(-32768, Math.min(32767, code & 8 ? pred - delta : pred + delta));
    index = Math.max(0, Math.min(88, index + INDEX[code]));
    out[i] = pred / 32768;
  }
  return out;
}

// To the server: who it's for, then the piece. [n][n × uint16 member id][piece]
export function packOut(targets, piece) {
  const out = new Uint8Array(1 + targets.length * 2 + piece.length);
  const view = new DataView(out.buffer);
  out[0] = targets.length;
  targets.forEach((id, i) => view.setUint16(1 + i * 2, id, true));
  out.set(piece, 1 + targets.length * 2);
  return out;
}

// From the server: who it's from, then the piece. [uint16 member id][piece]
export function unpackIn(buf) {
  const bytes = new Uint8Array(buf);
  if (bytes.length < 2) return null;
  return { from: bytes[0] | (bytes[1] << 8), piece: bytes.subarray(2) };
}

// Runs in the audio thread: averages the microphone down to RATE and hands over a
// piece every CHUNK samples.
export const WORKLET = `
class RelayTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${RATE};
    this.pos = 0;
    this.sum = 0;
    this.n = 0;
    this.buf = new Float32Array(${CHUNK});
    this.len = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i];
      this.n++;
      if (++this.pos >= this.ratio) {
        this.pos -= this.ratio;
        this.buf[this.len++] = this.sum / this.n;
        this.sum = 0;
        this.n = 0;
        if (this.len === ${CHUNK}) {
          this.port.postMessage(this.buf);
          this.buf = new Float32Array(${CHUNK});
          this.len = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('relay-tap', RelayTap);
`;
