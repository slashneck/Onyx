// Generates the synthetic track used for marketing captures. Entirely
// synthesized — no real music is read, copied, or referenced.
// Usage: node scripts/make-demo-audio.js <outDir>
const fs = require('node:fs');
const path = require('node:path');

const SR = 44100;
const SECONDS = 372; // 6:12 — matches the demo library's headline track

function writeWav(file, left, right) {
  const frames = left.length;
  const dataSize = frames * 2 * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  let off = 44;
  for (let i = 0; i < frames; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), off);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), off + 2);
    off += 4;
  }
  fs.writeFileSync(file, buf);
}

const env = (t, attack, decay) => (t < 0 ? 0 : t < attack ? t / attack : Math.exp(-(t - attack) / decay));

/**
 * Sectioned arrangement so different captures show visibly different spectra:
 * the intro is sparse and low, the middle is full-band, the back half opens up
 * the top end.
 */
function build() {
  const n = SECONDS * SR;
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const bpm = 124;
  const beat = 60 / bpm;
  const roots = [55, 55, 73.42, 65.41, 49, 82.41, 65.41, 61.74];

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const section = (t / SECONDS) * 4; // 0..4
    const density = Math.min(1, 0.35 + section * 0.3);
    const brightness = Math.min(1, 0.2 + Math.max(0, section - 1) * 0.42);

    const bi = Math.floor(t / beat);
    const tb = t - bi * beat;
    const root = roots[bi % roots.length];

    // kick
    const kick = Math.sin(2 * Math.PI * (128 * Math.exp(-tb * 32) + 44) * tb) * env(tb, 0.002, 0.085) * 0.9;

    // sub + bass
    const bassEnv = env(tb, 0.005, 0.26);
    const bass = (Math.sin(2 * Math.PI * root * t) * 0.62 + Math.sin(4 * Math.PI * root * t) * 0.2) * bassEnv * 0.44;

    // off-beat hat
    const half = tb - beat / 2;
    const hat = half > 0 ? (Math.random() * 2 - 1) * env(half, 0.001, 0.022) * 0.2 * brightness : 0;

    // sixteenth ticks in the back half
    const six = tb % (beat / 4);
    const tick = section > 2 ? (Math.random() * 2 - 1) * env(six, 0.0008, 0.008) * 0.07 * brightness : 0;

    // pad chord
    const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.06 * t);
    const pad =
      (Math.sin(2 * Math.PI * root * 4 * t) * 0.3 +
        Math.sin(2 * Math.PI * root * 5 * t + 1.1) * 0.24 +
        Math.sin(2 * Math.PI * root * 6 * t + 2.2) * 0.18) *
      0.13 *
      swell *
      density;

    // arpeggio that climbs the spectrum
    const step = Math.floor(t / (beat / 4)) % 8;
    const arpF = root * 8 * Math.pow(2, step / 12);
    const arp = Math.sin(2 * Math.PI * arpF * t) * env(six, 0.003, 0.05) * 0.11 * brightness;

    // airy top layer
    const air = (Math.random() * 2 - 1) * 0.014 * brightness * swell;

    const mono = kick + bass + hat + tick + pad + arp + air;
    const wide = arp * 0.5 + air * 2;
    const g = 0.8 * Math.min(1, t / 1.2) * Math.min(1, (SECONDS - t) / 2);

    left[i] = (mono + wide) * g;
    right[i] = (mono - wide) * g;
  }
  return [left, right];
}

const outDir = process.argv[2] || path.join(__dirname, '..', 'demo-audio');
fs.mkdirSync(outDir, { recursive: true });
const [l, r] = build();
writeWav(path.join(outDir, 'demo-source.wav'), l, r);
console.log('wrote demo audio to', outDir);
