import { BANDS, type AudioFrame } from './types';

/**
 * 8192 gives ~5.4 Hz bins at 44.1 kHz. The old 4096 put fewer than three bins
 * under the entire 28–60 Hz range, so the lowest bars were all reading the same
 * one or two bins and moving in lockstep.
 */
const FFT_SIZE = 8192;

/** Display range, in dBFS. Anything at or below the floor reads as nothing. */
const DB_FLOOR = -92;
const DB_CEIL = -12;

/**
 * Music averages a roughly -3 dB/octave (pink) spectrum, so a physically flat
 * analyser always looks bass-heavy. Tilting by +3 dB/octave makes pink noise
 * read flat, which is the standard calibration for a spectrum display — and it
 * replaces the hand-tuned fudge factor this used to apply.
 */
const PINK_REF_HZ = 1000;
const PINK_DB_PER_OCTAVE = 3;

const BAND_MIN_HZ = 28;
const BAND_MAX_HZ = 17000;

/** Display smoothing, as time constants so the result is frame-rate independent. */
const ATTACK_TAU = 0.022;
const RELEASE_TAU = 0.19;
const PEAK_HOLD_SEC = 0.5;
const PEAK_FALL_PER_SEC = 0.55;

/** Onset envelope resampled onto a fixed grid so tempo maths is rate-independent. */
const GRID_HZ = 100;
const GRID_LEN = 8 * GRID_HZ;
const TEMPO_MIN_BPM = 60;
const TEMPO_MAX_BPM = 200;
const TEMPO_EVERY_SEC = 0.5;
const TEMPO_CENTRE_BPM = 120;

/** Adaptive-threshold peak picking over the flux history. */
const FLUX_WINDOW = 40;
const FLUX_FACTOR = 1.6;
const FLUX_ABS_FLOOR = 0.09;
/** Refractory for raw onsets — these feed tempo, so they should be plentiful. */
const ONSET_MIN_GAP = 0.09;
/** Refractory for reported beats when there's no tempo to gate against. */
const BEAT_MIN_GAP = 0.2;
/** How close to a predicted beat an onset must land to count as one. */
const BEAT_WINDOW_PHASE = 0.18;
const BEAT_LOCK_CONFIDENCE = 0.3;

/**
 * Full-scale metering range. Distinct from the band display range: a single
 * narrow band is far quieter than the whole signal, so reusing the band ceiling
 * here pins every meter at maximum on any normally-mastered track.
 */
const METER_FLOOR_DB = -60;
const METER_CEIL_DB = 0;

/** True VU: 300 ms to reach 99% of a steady tone means tau ≈ 65 ms. */
const VU_TAU = 0.065;
/** Peak programme meter fallback, in dB per second. */
const PPM_FALL_DB_PER_SEC = 20;
const SILENCE_DBFS = -70;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Frame-rate independent approach toward a target. */
function approach(current: number, target: number, tau: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}

/** Band display scaling. */
function dbToUnit(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return clamp01((db - DB_FLOOR) / (DB_CEIL - DB_FLOOR));
}

/** Full-scale meter scaling, for loudness and peak readings. */
function meterToUnit(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return clamp01((db - METER_FLOOR_DB) / (METER_CEIL_DB - METER_FLOOR_DB));
}

/**
 * Owns the Web Audio graph for a single <audio> element and produces one
 * AudioFrame per animation frame. Nothing here knows about rendering.
 */
export class AudioEngine {
  readonly element: HTMLAudioElement;

  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private gain: GainNode | null = null;

  private freqDb = new Float32Array(0);
  private wave = new Float32Array(0);
  private bands = new Float32Array(BANDS);
  private bandPeaks = new Float32Array(BANDS);
  private peakHold = new Float32Array(BANDS);

  /** Pre-computed band geometry, rebuilt only when the graph changes. */
  private bandLoBin = new Float32Array(BANDS);
  private bandHiBin = new Float32Array(BANDS);
  private bandTiltDb = new Float32Array(BANDS);
  /** Unsmoothed band levels in dB — what onset detection differentiates. */
  private rawDb = new Float32Array(BANDS);
  private prevDb = new Float32Array(BANDS);

  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private waveL = new Float32Array(new ArrayBuffer(0));
  private waveR = new Float32Array(new ArrayBuffer(0));
  private vuL = 0;
  private vuR = 0;
  private ppmDbL = DB_FLOOR;
  private ppmDbR = DB_FLOOR;

  private fluxHistory: number[] = [];
  private prevFlux = 0;
  private lastOnsetAt = -1;
  private lastBeatAt = -1;
  private beatEnv = 0;

  private onsetGrid = new Float32Array(GRID_LEN);
  private gridWrite = 0;
  private gridAccum = 0;
  private gridPeak = 0;
  private tempoTimer = 0;
  private bpm = 0;
  private bpmConfidence = 0;
  private beatAnchor = 0;

  private levelSmooth = 0;
  private loudnessSmooth = 0;
  private bassSmooth = 0;
  private midSmooth = 0;
  private trebleSmooth = 0;
  private centroidSmooth = 0;
  private widthSmooth = 0;

  private startedAt = 0;
  private lastFrameAt = 0;
  private volume = 1;

  private frame: AudioFrame = {
    wave: new Float32Array(0),
    bands: this.bands,
    peaks: this.bandPeaks,
    bass: 0,
    mid: 0,
    treble: 0,
    level: 0,
    loudness: 0,
    levelL: 0,
    levelR: 0,
    peakL: 0,
    peakR: 0,
    beat: 0,
    beatHit: false,
    bpm: 0,
    beatPhase: 0,
    beatConfidence: 0,
    centroid: 0,
    stereoWidth: 0,
    silent: true,
    time: 0,
    dt: 0,
    sampleRate: 44100,
    playing: false,
    position: 0,
  };

  constructor(element: HTMLAudioElement) {
    this.element = element;
  }

  /** Lazily builds the graph — must run inside a user gesture the first time. */
  ensureGraph(): void {
    if (this.ctx) return;
    const Ctor: typeof AudioContext =
      window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor({ latencyHint: 'playback' });

    const source = ctx.createMediaElementSource(this.element);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    // No built-in smoothing: it would blunt exactly the frame-to-frame change
    // onset detection measures. Display smoothing is applied here instead,
    // where it can be time-based and have separate attack and release.
    analyser.smoothingTimeConstant = 0;
    analyser.minDecibels = DB_FLOOR;
    analyser.maxDecibels = 0;

    const gain = ctx.createGain();
    gain.gain.value = this.volume;

    source.connect(analyser);
    analyser.connect(gain);
    gain.connect(ctx.destination);

    // Side branch for per-channel metering. It never reaches the destination,
    // so it costs nothing audible.
    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    for (const a of [analyserL, analyserR]) {
      a.fftSize = 2048;
      a.smoothingTimeConstant = 0;
    }
    source.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);
    this.analyserL = analyserL;
    this.analyserR = analyserR;
    this.waveL = new Float32Array(analyserL.fftSize);
    this.waveR = new Float32Array(analyserR.fftSize);

    this.ctx = ctx;
    this.source = source;
    this.analyser = analyser;
    this.gain = gain;
    this.freqDb = new Float32Array(analyser.frequencyBinCount);
    this.wave = new Float32Array(analyser.fftSize);
    this.frame.wave = this.wave;
    this.frame.sampleRate = ctx.sampleRate;
    this.prevDb.fill(DB_FLOOR);
    this.rawDb.fill(DB_FLOOR);
    this.buildBandGeometry(ctx.sampleRate, analyser.frequencyBinCount);

    this.startedAt = performance.now() / 1000;
    this.lastFrameAt = this.startedAt;
  }

  /** Fractional bin edges per band, so low bands aren't quantised to one bin. */
  private buildBandGeometry(sampleRate: number, binCount: number): void {
    const nyquist = sampleRate / 2;
    const binHz = nyquist / binCount;
    const maxHz = Math.min(BAND_MAX_HZ, nyquist);
    const logMin = Math.log(BAND_MIN_HZ);
    const logMax = Math.log(maxHz);

    for (let i = 0; i < BANDS; i++) {
      const lo = Math.exp(logMin + ((logMax - logMin) * i) / BANDS);
      const hi = Math.exp(logMin + ((logMax - logMin) * (i + 1)) / BANDS);
      this.bandLoBin[i] = lo / binHz;
      this.bandHiBin[i] = hi / binHz;
      const centre = Math.sqrt(lo * hi);
      this.bandTiltDb[i] = PINK_DB_PER_OCTAVE * Math.log2(centre / PINK_REF_HZ);
    }
  }

  async resume(): Promise<void> {
    this.ensureGraph();
    if (this.ctx && this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* browser will retry on the next gesture */
      }
    }
  }

  setVolume(value: number): void {
    this.volume = clamp01(value);
    if (this.gain) this.gain.gain.value = this.volume;
    // Keep the element itself at unity; the gain node is the real control.
    this.element.volume = 1;
  }

  get isReady(): boolean {
    return this.analyser !== null;
  }

  /**
   * Integrates power across each band's fractional bin span. Partial bins at the
   * edges are weighted by their overlap, and a band narrower than one bin is
   * interpolated rather than snapped — which is what removes the stair-stepping
   * the old integer bucketing produced across the bottom two octaves.
   */
  private computeBands(dt: number, silent: boolean): void {
    const n = this.freqDb.length;
    if (!n) return;

    for (let i = 0; i < BANDS; i++) {
      const lo = this.bandLoBin[i];
      const hi = this.bandHiBin[i];
      let db: number;

      if (hi - lo < 1) {
        const centre = (lo + hi) / 2;
        const i0 = Math.max(0, Math.min(n - 1, Math.floor(centre)));
        const i1 = Math.min(n - 1, i0 + 1);
        const t = centre - i0;
        const d0 = Number.isFinite(this.freqDb[i0]) ? this.freqDb[i0] : DB_FLOOR;
        const d1 = Number.isFinite(this.freqDb[i1]) ? this.freqDb[i1] : DB_FLOOR;
        db = d0 + (d1 - d0) * t;
      } else {
        let power = 0;
        let weight = 0;
        const from = Math.max(0, Math.floor(lo));
        const to = Math.min(n, Math.ceil(hi));
        for (let b = from; b < to; b++) {
          const overlap = Math.min(b + 1, hi) - Math.max(b, lo);
          if (overlap <= 0) continue;
          const value = this.freqDb[b];
          power += overlap * Math.pow(10, (Number.isFinite(value) ? value : DB_FLOOR) / 10);
          weight += overlap;
        }
        db = weight > 0 ? 10 * Math.log10(power / weight) : DB_FLOOR;
      }

      if (!Number.isFinite(db)) db = DB_FLOOR;
      this.rawDb[i] = Math.max(DB_FLOOR, db);

      const target = silent ? 0 : dbToUnit(db + this.bandTiltDb[i]);
      const prev = this.bands[i];
      this.bands[i] = approach(prev, target, target > prev ? ATTACK_TAU : RELEASE_TAU, dt);

      // Peak caps: hold briefly at the high-water mark, then fall at a fixed rate.
      if (this.bands[i] >= this.bandPeaks[i]) {
        this.bandPeaks[i] = this.bands[i];
        this.peakHold[i] = PEAK_HOLD_SEC;
      } else if (this.peakHold[i] > 0) {
        this.peakHold[i] -= dt;
      } else {
        this.bandPeaks[i] = Math.max(this.bands[i], this.bandPeaks[i] - PEAK_FALL_PER_SEC * dt);
      }
    }
  }

  /**
   * Log-domain spectral flux: the summed dB *rise* across the band set.
   *
   * Working in dB rather than linear magnitude is what makes this hold up on a
   * loudness-war master. A linear-domain flux scales with absolute level, so on
   * a permanently-hot mix every frame looks busy and nothing stands out; a dB
   * difference is a ratio, so a kick that doubles the low end reads the same
   * whether the track sits at -20 or -6 dBFS.
   */
  private computeFlux(silent: boolean): number {
    if (silent) {
      this.prevDb.set(this.rawDb);
      return 0;
    }
    let flux = 0;
    for (let i = 0; i < BANDS; i++) {
      const rise = this.rawDb[i] - this.prevDb[i];
      // Ignore bands that are essentially silent: a jump from -90 to -70 dB is
      // a big ratio and completely inaudible.
      if (rise > 0 && this.bands[i] > 0.035) flux += rise;
      this.prevDb[i] = this.rawDb[i];
    }
    return flux / BANDS;
  }

  /** Median of the recent flux history — robust where a mean is dragged by spikes. */
  private fluxThreshold(): number {
    const window = this.fluxHistory;
    if (window.length < 8) return Number.POSITIVE_INFINITY;
    const sorted = window.slice().sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    return Math.max(median * FLUX_FACTOR, FLUX_ABS_FLOOR);
  }

  /** Feeds the onset envelope onto a fixed-rate grid for tempo estimation. */
  private pushOnsetGrid(flux: number, dt: number): void {
    const step = 1 / GRID_HZ;
    this.gridAccum += dt;
    this.gridPeak = Math.max(this.gridPeak, flux);
    while (this.gridAccum >= step) {
      this.gridAccum -= step;
      this.onsetGrid[this.gridWrite] = this.gridPeak;
      this.gridWrite = (this.gridWrite + 1) % GRID_LEN;
      this.gridPeak = 0;
    }
  }

  /**
   * Tempo by autocorrelating the onset envelope, weighted by a log-normal prior
   * around 120 BPM. The prior is what keeps it from locking an octave out — a
   * half-time or double-time lag correlates just as well on its own.
   */
  private estimateTempo(): void {
    const grid = new Float32Array(GRID_LEN);
    for (let i = 0; i < GRID_LEN; i++) grid[i] = this.onsetGrid[(this.gridWrite + i) % GRID_LEN];

    let mean = 0;
    for (let i = 0; i < GRID_LEN; i++) mean += grid[i];
    mean /= GRID_LEN;
    if (mean <= 1e-6) {
      this.bpmConfidence = Math.max(0, this.bpmConfidence - 0.3);
      if (this.bpmConfidence <= 0.05) this.bpm = 0;
      return;
    }
    for (let i = 0; i < GRID_LEN; i++) grid[i] -= mean;

    const minLag = Math.floor((60 / TEMPO_MAX_BPM) * GRID_HZ);
    const maxLag = Math.ceil((60 / TEMPO_MIN_BPM) * GRID_HZ);

    let bestLag = 0;
    let bestScore = 0;
    let scoreSum = 0;
    let scoreCount = 0;
    const scores = new Float32Array(maxLag + 2);

    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = lag; i < GRID_LEN; i++) sum += grid[i] * grid[i - lag];
      sum /= GRID_LEN - lag;

      const bpm = (60 * GRID_HZ) / lag;
      const octave = Math.log2(bpm / TEMPO_CENTRE_BPM);
      // Narrower than the textbook 0.9: a musically-valid half-time lag often
      // correlates better than the literal pulse, and a tighter prior keeps the
      // estimate in the 90-160 range most music actually sits in.
      const prior = Math.exp(-0.5 * (octave / 0.7) ** 2);
      const score = sum * prior;

      scores[lag] = score;
      scoreSum += Math.max(0, score);
      scoreCount++;
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }

    if (!bestLag || bestScore <= 0) {
      this.bpmConfidence = Math.max(0, this.bpmConfidence - 0.3);
      return;
    }

    // The grid quantises lag to 10 ms steps, which at faster tempos is a couple
    // of BPM per step. Fitting a parabola through the peak and its neighbours
    // recovers the sub-step position and lands on the true tempo.
    let refinedLag = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const a = scores[bestLag - 1];
      const b = scores[bestLag];
      const c = scores[bestLag + 1];
      const denom = a - 2 * b + c;
      if (denom !== 0) {
        const shift = (0.5 * (a - c)) / denom;
        // A true vertex between the sampled peak and its neighbours lies within
        // half a step. Anything larger means the peak isn't parabolic and the
        // fit is fitting noise, so the unrefined lag is the better answer.
        if (Math.abs(shift) <= 0.5) refinedLag = bestLag + shift;
      }
    }

    const candidate = (60 * GRID_HZ) / refinedLag;
    const avg = scoreCount ? scoreSum / scoreCount : 0;
    const confidence = clamp01(avg > 0 ? bestScore / (avg * 6) : 0);

    // Hysteresis: only move off a confident reading for a clearly better one.
    if (this.bpm === 0 || confidence > this.bpmConfidence * 0.8 || Math.abs(candidate - this.bpm) < 2) {
      this.bpm = this.bpm === 0 ? candidate : this.bpm + (candidate - this.bpm) * 0.35;
    }
    this.bpmConfidence = this.bpmConfidence + (confidence - this.bpmConfidence) * 0.5;
  }

  /** Phase-locks the beat grid to a detected onset. */
  private lockPhase(now: number): void {
    if (this.bpm <= 0) {
      this.beatAnchor = now;
      return;
    }
    const period = 60 / this.bpm;
    const k = Math.round((now - this.beatAnchor) / period);
    const expected = this.beatAnchor + k * period;
    const error = now - expected;
    // Close enough to the predicted beat: nudge, don't jump. Otherwise the
    // grid has drifted off the music and is worth re-anchoring outright.
    if (Math.abs(error) < period * 0.25) this.beatAnchor += error * 0.25;
    else this.beatAnchor = now;
  }

  /**
   * Clears everything that describes "the music playing right now".
   *
   * Tempo is estimated from an eight-second onset history, so without this a
   * new track inherits the previous one's grid, BPM and beat phase and can sit
   * locked to the wrong tempo for as long as the hysteresis takes to give up.
   */
  resetAnalysis(): void {
    this.onsetGrid.fill(0);
    this.gridWrite = 0;
    this.gridAccum = 0;
    this.gridPeak = 0;
    this.tempoTimer = 0;
    this.bpm = 0;
    this.bpmConfidence = 0;
    this.beatAnchor = performance.now() / 1000;
    this.fluxHistory.length = 0;
    this.prevFlux = 0;
    this.lastOnsetAt = -1;
    this.lastBeatAt = -1;
    this.beatEnv = 0;
    this.prevDb.fill(DB_FLOOR);
    this.rawDb.fill(DB_FLOOR);
    this.bands.fill(0);
    this.bandPeaks.fill(0);
    this.peakHold.fill(0);
    this.ppmDbL = DB_FLOOR;
    this.ppmDbR = DB_FLOOR;
    this.vuL = 0;
    this.vuR = 0;
  }

  /** Peak envelope per band, useful for cap markers. */
  get peaks(): Float32Array {
    return this.bandPeaks;
  }

  /** Total transients detected since start — used by the test harness. */
  beatCount = 0;

  /** The most recent frame. The object is reused; read it, don't retain it. */
  get lastFrame(): AudioFrame {
    return this.frame;
  }

  private channelMetrics(
    buf: Float32Array<ArrayBuffer>,
    analyser: AnalyserNode | null,
    dt: number,
    vu: number,
    ppmDb: number,
  ): { vu: number; ppmDb: number } {
    if (!analyser) return { vu, ppmDb };
    analyser.getFloatTimeDomainData(buf);
    let sq = 0;
    let peak = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i];
      sq += v * v;
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
    }
    const rms = Math.sqrt(sq / buf.length);
    // VU is an averaging meter: symmetric ballistics on the linear value.
    const nextVu = approach(vu, rms, VU_TAU, dt);
    // PPM: instant attack, fixed dB/s fallback.
    const peakDb = peak > 0 ? 20 * Math.log10(peak) : DB_FLOOR;
    const decayed = ppmDb - PPM_FALL_DB_PER_SEC * dt;
    return { vu: nextVu, ppmDb: Math.max(peakDb, decayed, DB_FLOOR) };
  }

  /** Samples the analyser and returns the (reused) frame object. */
  read(playing: boolean, position = this.element.currentTime || 0): AudioFrame {
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0.0005, now - this.lastFrameAt));
    this.lastFrameAt = now;

    const f = this.frame;
    f.time = now - this.startedAt;
    f.dt = dt;
    f.playing = playing;
    f.position = position;

    if (!this.analyser) {
      f.beatHit = false;
      return f;
    }

    this.analyser.getFloatFrequencyData(this.freqDb);
    this.analyser.getFloatTimeDomainData(this.wave);

    // Overall loudness straight from the time domain.
    let sumSq = 0;
    let peakAbs = 0;
    for (let i = 0; i < this.wave.length; i++) {
      const v = this.wave[i];
      sumSq += v * v;
      const a = v < 0 ? -v : v;
      if (a > peakAbs) peakAbs = a;
    }
    const rms = Math.sqrt(sumSq / this.wave.length);
    const rmsDb = rms > 0 ? 20 * Math.log10(rms) : DB_FLOOR;
    const silent = !playing || rmsDb < SILENCE_DBFS;

    this.computeBands(dt, silent);

    // Band energies from the finished band set, so they inherit the same
    // calibration as the display rather than being measured a second way.
    const bandAt = (hz: number) =>
      Math.max(0, Math.min(BANDS - 1, Math.round((Math.log(hz / BAND_MIN_HZ) / Math.log(BAND_MAX_HZ / BAND_MIN_HZ)) * BANDS)));
    const average = (fromHz: number, toHz: number) => {
      const a = bandAt(fromHz);
      const b = Math.max(a + 1, bandAt(toHz));
      let sum = 0;
      for (let i = a; i < b; i++) sum += this.bands[i];
      return sum / (b - a);
    };
    const bass = average(28, 160);
    const mid = average(160, 2000);
    const treble = average(2000, 12000);

    // Spectral centroid, as a 0..1 position along the same log axis the bands
    // use — a cheap, stable "brightness" figure.
    let weighted = 0;
    let total = 0;
    for (let i = 0; i < BANDS; i++) {
      weighted += this.bands[i] * i;
      total += this.bands[i];
    }
    const centroid = total > 1e-5 ? weighted / total / BANDS : 0;

    const level = clamp01(rms * 2.1);
    const loudness = silent ? 0 : meterToUnit(rmsDb);

    this.bassSmooth = approach(this.bassSmooth, bass, bass > this.bassSmooth ? ATTACK_TAU : RELEASE_TAU, dt);
    this.midSmooth = approach(this.midSmooth, mid, mid > this.midSmooth ? ATTACK_TAU : RELEASE_TAU, dt);
    this.trebleSmooth = approach(this.trebleSmooth, treble, treble > this.trebleSmooth ? ATTACK_TAU : RELEASE_TAU, dt);
    this.levelSmooth = approach(this.levelSmooth, level, level > this.levelSmooth ? 0.03 : 0.16, dt);
    this.loudnessSmooth = approach(this.loudnessSmooth, loudness, loudness > this.loudnessSmooth ? 0.02 : 0.14, dt);
    this.centroidSmooth = approach(this.centroidSmooth, centroid, 0.12, dt);

    const metricsL = this.channelMetrics(this.waveL, this.analyserL, dt, this.vuL, this.ppmDbL);
    const metricsR = this.channelMetrics(this.waveR, this.analyserR, dt, this.vuR, this.ppmDbR);
    this.vuL = metricsL.vu;
    this.vuR = metricsR.vu;
    this.ppmDbL = metricsL.ppmDb;
    this.ppmDbR = metricsR.ppmDb;

    // Stereo width from the correlation between channels: 0 is mono, 1 is
    // fully decorrelated or out of phase.
    let dot = 0;
    let energyL = 0;
    let energyR = 0;
    const pairs = Math.min(this.waveL.length, this.waveR.length);
    for (let i = 0; i < pairs; i++) {
      dot += this.waveL[i] * this.waveR[i];
      energyL += this.waveL[i] * this.waveL[i];
      energyR += this.waveR[i] * this.waveR[i];
    }
    const denom = Math.sqrt(energyL * energyR);
    const correlation = denom > 1e-9 ? dot / denom : 1;
    this.widthSmooth = approach(this.widthSmooth, clamp01((1 - correlation) / 2), 0.2, dt);

    // --- onsets, tempo, phase ---
    const flux = this.computeFlux(silent);
    this.fluxHistory.push(flux);
    if (this.fluxHistory.length > FLUX_WINDOW) this.fluxHistory.shift();
    this.pushOnsetGrid(flux, dt);

    this.tempoTimer += dt;
    if (this.tempoTimer >= TEMPO_EVERY_SEC) {
      this.tempoTimer = 0;
      this.estimateTempo();
    }

    // Raw onsets stay deliberately sensitive: every hat and sixteenth is signal
    // the tempo estimator needs to correlate against.
    const threshold = this.fluxThreshold();
    const onset =
      !silent && flux > threshold && flux > this.prevFlux && now - this.lastOnsetAt > ONSET_MIN_GAP;
    this.prevFlux = flux;
    if (onset) {
      this.lastOnsetAt = now;
      this.lockPhase(now);
    }

    const period = this.bpm > 0 ? 60 / this.bpm : 0;
    const rawPhase = period > 0 ? ((now - this.beatAnchor) / period) % 1 : 0;

    /*
     * `beatHit` means a beat, not merely a transient. Once there's a confident
     * tempo, only onsets landing near the predicted grid qualify — which is
     * what stops the beat-reactive modes flashing on every hi-hat while still
     * letting the detector see them.
     */
    let hit = false;
    if (onset) {
      if (period > 0 && this.bpmConfidence > BEAT_LOCK_CONFIDENCE) {
        const distance = Math.min(rawPhase, 1 - rawPhase);
        hit = distance < BEAT_WINDOW_PHASE && now - this.lastBeatAt > period * 0.6;
      } else {
        hit = now - this.lastBeatAt > BEAT_MIN_GAP;
      }
    }

    if (hit) {
      this.lastBeatAt = now;
      this.beatEnv = 1;
      this.beatCount++;
    } else {
      this.beatEnv = Math.max(0, this.beatEnv - dt * 3.4);
    }

    f.bass = this.bassSmooth;
    f.mid = this.midSmooth;
    f.treble = this.trebleSmooth;
    f.level = this.levelSmooth;
    f.loudness = this.loudnessSmooth;
    f.levelL = clamp01(this.vuL * 2.1);
    f.levelR = clamp01(this.vuR * 2.1);
    f.peakL = meterToUnit(this.ppmDbL);
    f.peakR = meterToUnit(this.ppmDbR);
    f.beat = this.beatEnv;
    f.beatHit = hit;
    f.bpm = this.bpmConfidence > 0.15 ? this.bpm : 0;
    f.beatPhase = rawPhase < 0 ? rawPhase + 1 : rawPhase;
    f.beatConfidence = this.bpmConfidence;
    f.centroid = this.centroidSmooth;
    f.stereoWidth = this.widthSmooth;
    f.silent = silent;
    return f;
  }

  dispose(): void {
    try {
      this.source?.disconnect();
      this.analyser?.disconnect();
      this.gain?.disconnect();
      void this.ctx?.close();
    } catch {
      /* nothing left to tear down */
    }
    this.ctx = null;
    this.source = null;
    this.analyser = null;
    this.gain = null;
  }
}
