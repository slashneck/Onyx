import type { AudioFrame } from '../../audio/types';
import { approach, clamp01, verticalGlow, white } from '../draw';
import type { Surface, Visualizer } from '../types';

/**
 * Frequency bars on a reflective floor. Peak caps hang and fall; the whole
 * field breathes with the beat.
 */
export function createSpectrum(): Visualizer {
  let bloom = 0;

  return {
    id: 'spectrum',
    name: 'Spectrum',
    blurb: 'Log-spaced frequency bars with falling peak caps',

    init() {
      bloom = 0;
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      const bands = frame.bands;
      // Peak caps come from the engine, which holds then falls at a fixed rate
      // in seconds — the mode's own version drifted with the frame rate.
      const peaks = frame.peaks;
      const n = bands.length;

      ctx.clearRect(0, 0, width, height);

      bloom = approach(bloom, frame.beat * 0.7 + frame.level * 0.5, 0.1, frame.dt);

      const padX = Math.max(48, width * 0.06);
      const usable = width - padX * 2;
      const gap = Math.max(1.5, usable / n * 0.28);
      const bw = (usable - gap * (n - 1)) / n;
      const floor = height * 0.68;
      const maxH = height * 0.5;

      // Horizon line — gives the reflection something to sit on.
      ctx.fillStyle = white(0.05 + bloom * 0.07);
      ctx.fillRect(padX - 12, floor, usable + 24, 1);

      ctx.save();
      for (let i = 0; i < n; i++) {
        const v = clamp01(bands[i]);
        // A minimum-height bar on every silent band reads as a dashed line
        // across the floor. Silent bands draw nothing; the horizon carries it.
        if (v < 0.012 && peaks[i] < 0.035) continue;
        const h = Math.max(1.5, v * maxH * (0.85 + bloom * 0.3));
        const x = padX + i * (bw + gap);
        const top = floor - h;

        // main bar
        ctx.fillStyle = verticalGlow(ctx, top, floor, 0.95, 0.14 + v * 0.2);
        ctx.shadowColor = white(0.35 * v + bloom * 0.25);
        ctx.shadowBlur = 10 + v * 26 + bloom * 18;
        ctx.fillRect(x, top, bw, h);
        ctx.shadowBlur = 0;

        // bright cap on the bar itself
        ctx.fillStyle = white(0.12 + v * 0.88);
        ctx.fillRect(x, top, bw, 1.4);

        // reflection — deliberately short, so it reads as a surface, not a mirror
        const rh = h * 0.4;
        ctx.fillStyle = verticalGlow(ctx, floor, floor + rh, 0.14 + v * 0.12, 0);
        ctx.fillRect(x, floor + 1, bw, rh);

        // Caps on near-silent bands would just be a dashed line along the floor.
        if (peaks[i] > 0.035) {
          const py = floor - peaks[i] * maxH * (0.85 + bloom * 0.3);
          ctx.fillStyle = white(0.18 + peaks[i] * 0.5);
          ctx.fillRect(x, py - 1.6, bw, 1.6);
        }
      }
      ctx.restore();
    },
  };
}
