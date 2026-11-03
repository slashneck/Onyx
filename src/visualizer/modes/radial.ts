import type { AudioFrame } from '../../audio/types';
import { BANDS } from '../../audio/types';
import { approach, clamp01, white } from '../draw';
import type { Surface, Visualizer } from '../types';

/** Waveform points around the inner ring. */
const WAVE_POINTS = 280;
/** About 46 ms at 44.1 kHz: a couple of cycles of a bass note, readable as a shape. */
const WAVE_SAMPLES = 2048;
/** The last part of the loop blends into its start so the ring closes cleanly. */
const WAVE_BLEND = 0.08;
const MAX_RINGS = 3;
const FREQUENCY_LABELS = [
  { hz: 100, text: '100' },
  { hz: 1000, text: '1k' },
  { hz: 10000, text: '10k' },
];
const BAND_MIN_HZ = 28;
const BAND_MAX_HZ = 17000;

function bandForHz(hz: number): number {
  return (Math.log(hz / BAND_MIN_HZ) / Math.log(BAND_MAX_HZ / BAND_MIN_HZ)) * (BANDS - 1);
}

/**
 * A circular instrument rather than a spinning shape: bass at the bottom, treble
 * at the top, mirrored left and right, and nothing rotates, so a spot on the ring
 * always means the same pitch. The real waveform runs around the inside.
 */
export function createRadial(): Visualizer {
  const peaks = new Float32Array(BANDS);
  const peakHold = new Float32Array(BANDS);
  const smooth = new Float32Array(BANDS);
  const smoothTemp = new Float32Array(BANDS);
  const wave = new Float32Array(WAVE_POINTS);
  const rings: Array<{ r: number; a: number }> = [];
  let core = 0;

  /** Starts on a rising zero crossing, so the shape holds still instead of jittering. */
  function sampleWave(source: Float32Array): void {
    const usable = source.length - WAVE_SAMPLES;
    let start = Math.max(0, usable);
    for (let i = Math.max(1, usable - WAVE_SAMPLES); i < usable; i++) {
      if (source[i - 1] < 0 && source[i] >= 0) {
        start = i;
        break;
      }
    }
    for (let i = 0; i < WAVE_POINTS; i++) {
      wave[i] = source[start + Math.floor((i / WAVE_POINTS) * WAVE_SAMPLES)] ?? 0;
    }
    const blend = Math.floor(WAVE_POINTS * WAVE_BLEND);
    for (let i = 0; i < blend; i++) {
      const t = (i + 1) / blend;
      wave[WAVE_POINTS - blend + i] = wave[WAVE_POINTS - blend + i] * (1 - t * t) + wave[0] * t * t;
    }
  }

  return {
    id: 'radial',
    name: 'Radial',
    blurb: 'Circular spectrum around the live waveform, bass at the bottom',

    init() {
      peaks.fill(0);
      peakHold.fill(0);
      rings.length = 0;
      core = 0;
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      ctx.clearRect(0, 0, width, height);

      const size = Math.min(width, height);
      const cx = width / 2;
      const cy = height / 2;
      const base = size * 0.2;
      const reach = size * 0.24;

      // A little softening across pitch, so the outline reads as one shape and
      // a lone note doesn't draw a spike across half the stage.
      smooth.set(frame.live);
      for (let pass = 0; pass < 3; pass++) {
        smoothTemp.set(smooth);
        for (let i = 0; i < BANDS; i++) {
          smooth[i] =
            (smoothTemp[Math.max(0, i - 1)] + smoothTemp[i] * 2 + smoothTemp[Math.min(BANDS - 1, i + 1)]) / 4;
        }
      }
      const live = smooth;

      core = approach(core, frame.kick, frame.kick > core ? 0.015 : 0.14, frame.dt);

      // Band position to a point: angle 0 is straight down, PI straight up.
      const px = (a: number, r: number, side: number) => cx + Math.sin(a) * r * side;
      const py = (a: number, r: number) => cy + Math.cos(a) * r;
      const angleOf = (i: number) => (i / (BANDS - 1)) * Math.PI;
      const radiusOf = (v: number) => base + 3 + v * v * reach;

      // --- beat rings, only for beats that stand out ---
      if (frame.beatHit && frame.beatStrength > 0.6 && rings.length < MAX_RINGS) {
        rings.push({ r: base + reach * 0.3, a: frame.beatStrength * 0.32 });
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        ring.r += frame.dt * size * 0.28;
        ring.a -= frame.dt * 0.42;
        if (ring.a <= 0.005) {
          rings.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
        ctx.strokeStyle = white(ring.a);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // --- comb of fine spokes, one path so the whole lot is a single draw ---
      ctx.beginPath();
      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < BANDS; i++) {
          const a = angleOf(i);
          ctx.moveTo(px(a, base + 3, side), py(a, base + 3));
          ctx.lineTo(px(a, radiusOf(live[i]), side), py(a, radiusOf(live[i])));
        }
      }
      ctx.strokeStyle = white(0.42);
      ctx.lineWidth = Math.max(1, (size / 1000) * 1.6);
      ctx.stroke();

      // --- the outline of the spectrum, smoothed through the midpoints ---
      const outline = (values: Float32Array, side: number, first: boolean) => {
        for (let i = 0; i < BANDS - 1; i++) {
          const a = angleOf(i);
          const b = angleOf(i + 1);
          const ra = radiusOf(values[i]);
          const rb = radiusOf(values[i + 1]);
          const mx = (px(a, ra, side) + px(b, rb, side)) / 2;
          const my = (py(a, ra) + py(b, rb)) / 2;
          if (i === 0 && first) ctx.moveTo(px(a, ra, side), py(a, ra));
          ctx.quadraticCurveTo(px(a, ra, side), py(a, ra), mx, my);
        }
      };

      ctx.beginPath();
      outline(live, 1, true);
      ctx.lineTo(px(Math.PI, radiusOf(live[BANDS - 1]), -1), py(Math.PI, radiusOf(live[BANDS - 1])));
      // Back down the left side, top to bottom.
      for (let i = BANDS - 1; i > 0; i--) {
        const a = angleOf(i);
        const b = angleOf(i - 1);
        const ra = radiusOf(live[i]);
        const rb = radiusOf(live[i - 1]);
        ctx.quadraticCurveTo(px(a, ra, -1), py(a, ra), (px(a, ra, -1) + px(b, rb, -1)) / 2, (py(a, ra) + py(b, rb)) / 2);
      }
      ctx.closePath();
      const fill = ctx.createRadialGradient(cx, cy, base, cx, cy, base + reach);
      fill.addColorStop(0, white(0.02));
      fill.addColorStop(1, white(0.2));
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.shadowColor = white(0.45);
      ctx.shadowBlur = 10 + core * 16;
      ctx.strokeStyle = white(0.92);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // --- peak contour: where each pitch got to a moment ago ---
      for (let i = 0; i < BANDS; i++) {
        if (live[i] >= peaks[i]) {
          peaks[i] = live[i];
          peakHold[i] = 0.2;
        } else if (peakHold[i] > 0) {
          peakHold[i] -= frame.dt;
        } else {
          peaks[i] = Math.max(live[i], peaks[i] - frame.dt * 0.9);
        }
      }
      ctx.beginPath();
      outline(peaks, 1, true);
      outline(peaks, -1, true);
      ctx.strokeStyle = white(0.14);
      ctx.lineWidth = 1;
      ctx.stroke();

      // --- base ring and pitch markers ---
      ctx.beginPath();
      ctx.arc(cx, cy, base, 0, Math.PI * 2);
      ctx.strokeStyle = white(0.16);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = `500 ${Math.max(9, size * 0.013).toFixed(1)}px "Inter", "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const mark of FREQUENCY_LABELS) {
        const a = angleOf(bandForHz(mark.hz));
        for (let side = -1; side <= 1; side += 2) {
          ctx.beginPath();
          ctx.moveTo(px(a, base - 5, side), py(a, base - 5));
          ctx.lineTo(px(a, base, side), py(a, base));
          ctx.strokeStyle = white(0.35);
          ctx.stroke();
          if (side === 1) {
            ctx.fillStyle = white(0.3);
            ctx.fillText(mark.text, px(a, base - 16, side), py(a, base - 16));
          }
        }
      }

      // --- the live waveform, around the inside ---
      sampleWave(frame.wave);
      const waveBase = base * 0.58;
      const waveAmp = base * 0.3;
      ctx.beginPath();
      for (let i = 0; i < WAVE_POINTS; i++) {
        const a = (i / WAVE_POINTS) * Math.PI * 2;
        const r = waveBase + clamp01(Math.abs(wave[i])) * Math.sign(wave[i]) * waveAmp;
        const x = cx + Math.sin(a) * r;
        const y = cy + Math.cos(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.shadowColor = white(0.5);
      ctx.shadowBlur = 6 + core * 12;
      ctx.strokeStyle = white(0.78);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // A small core that jumps on kicks.
      const coreR = base * (0.035 + core * 0.075);
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fillStyle = white(0.35 + core * 0.6);
      ctx.fill();
    },
  };
}
