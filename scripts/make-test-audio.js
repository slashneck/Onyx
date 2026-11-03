// Generates deterministic WAV files for testing playback + visualizer reactivity.
// Usage: node scripts/make-test-audio.js <outDir>
const fs = require('fs');
const path = require('path');

const SR = 44100;

function writeWav(file, channels) {
  const frames = channels[0].length;
  const ch = channels.length;
  const bytesPerSample = 2;
  const dataSize = frames * ch * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(ch, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * ch * bytesPerSample, 28);
  buf.writeUInt16LE(ch * bytesPerSample, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  let off = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      buf.writeInt16LE(Math.round(v * 32767), off);
      off += 2;
    }
  }
  fs.writeFileSync(file, buf);
}

function env(t, attack, decay) {
  if (t < 0) return 0;
  if (t < attack) return t / attack;
  return Math.exp(-(t - attack) / decay);
}

/** Four-on-the-floor with bass, chords and a hat — plenty for beat detection. */
function makeBeatTrack(seconds, bpm) {
  const n = Math.floor(seconds * SR);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const beat = 60 / bpm;
  const notes = [55, 55, 73.42, 65.41, 55, 82.41, 65.41, 61.74];

  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const beatIndex = Math.floor(t / beat);
    const tb = t - beatIndex * beat;

    // kick
    const kickEnv = env(tb, 0.002, 0.09);
    const kickFreq = 132 * Math.exp(-tb * 34) + 44;
    const kick = Math.sin(2 * Math.PI * kickFreq * tb) * kickEnv * 0.85;

    // bass
    const note = notes[beatIndex % notes.length];
    const bassEnv = env(tb, 0.006, 0.24);
    const bass =
      (Math.sin(2 * Math.PI * note * t) * 0.6 + Math.sin(4 * Math.PI * note * t) * 0.22) * bassEnv * 0.42;

    // off-beat hat (noise burst)
    const half = tb - beat / 2;
    const hatEnv = half > 0 ? env(half, 0.001, 0.026) : 0;
    const hat = (Math.random() * 2 - 1) * hatEnv * 0.16;

    // sustained chord with slow movement, so mids/highs are never empty
    const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.08 * t);
    const chord =
      (Math.sin(2 * Math.PI * note * 4 * t) * 0.3 +
        Math.sin(2 * Math.PI * note * 5 * t + 1.1) * 0.22 +
        Math.sin(2 * Math.PI * note * 6 * t + 2.2) * 0.16) *
      0.12 *
      swell;

    // a lead that sweeps up the spectrum every 8 beats
    const sweepPhase = (t % (beat * 8)) / (beat * 8);
    const lead = Math.sin(2 * Math.PI * (300 + sweepPhase * 5200) * t) * 0.07 * (0.3 + 0.7 * sweepPhase);

    const mono = kick + bass + hat + chord + lead;
    const fadeIn = Math.min(1, t / 0.4);
    const fadeOut = Math.min(1, (seconds - t) / 0.6);
    const g = 0.8 * fadeIn * Math.max(0, fadeOut);

    left[i] = (mono + lead * 0.4) * g;
    right[i] = (mono - lead * 0.4) * g;
  }
  return [left, right];
}

/** Slow sine sweep — a clean, obvious shape for spectrum/cascade modes. */
function makeSweep(seconds) {
  const n = Math.floor(seconds * SR);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const p = t / seconds;
    const f = 40 * Math.pow(400, p);
    const phase = (2 * Math.PI * 40 * (Math.pow(400, p) - 1)) / Math.log(400) / (1 / seconds) / seconds;
    const v = Math.sin(phase) * 0.55 + Math.sin(2 * Math.PI * f * 2 * t) * 0.12;
    const g = Math.min(1, t / 0.3) * Math.min(1, (seconds - t) / 0.3);
    left[i] = v * g;
    right[i] = v * g;
  }
  return [left, right];
}

/**
 * The same groove through a hard limiter, the way commercial masters arrive.
 * Levels barely move and every band sits near the top, which is the case the
 * analysis has to keep reacting to.
 */
function makeLoudMaster(seconds, bpm) {
  const [left, right] = makeBeatTrack(seconds, bpm);
  for (const channel of [left, right]) {
    for (let i = 0; i < channel.length; i++) channel[i] = Math.tanh(channel[i] * 7) * 0.97;
  }
  return [left, right];
}

const outDir = process.argv[2] || path.join(__dirname, '..', 'test-audio');
fs.mkdirSync(outDir, { recursive: true });

writeWav(path.join(outDir, '01 Pulse Test 120bpm.wav'), makeBeatTrack(45, 120));
writeWav(path.join(outDir, '02 Drive Test 140bpm.wav'), makeBeatTrack(30, 140));
writeWav(path.join(outDir, '03 Spectrum Sweep.wav'), makeSweep(24));
writeWav(path.join(outDir, '04 Loud Master 128bpm.wav'), makeLoudMaster(30, 128));

console.log('wrote test audio to', outDir);
