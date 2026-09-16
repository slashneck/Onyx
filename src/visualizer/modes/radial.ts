import type { AudioFrame } from '../../audio/types';
import { approach, clamp01, white } from '../draw';
import type { Surface, Visualizer } from '../types';

/**
 * Circular spectrum: mirrored spokes around a breathing core, with beat rings
 * that expand and dissolve.
 */
export function createRadial(): Visualizer {
  let rotation = 0;
  let core = 0;
  const rings: Array<{ r: number; a: number }> = [];

  return {
    id: 'radial',
    name: 'Radial',
    blurb: 'Mirrored circular spectrum with expanding beat rings',

    init() {
      rotation = 0;
      core = 0;
      rings.length = 0;
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const base = Math.min(width, height) * 0.19;
      const maxLen = Math.min(width, height) * 0.3;

      core = approach(core, clamp01(frame.bass * 1.25 + frame.beat * 0.45), 0.085, frame.dt);
      // With a confident tempo the ring rotates in time with the track rather
      // than at an arbitrary rate — one full turn per bar.
      const barsPerSec = frame.bpm > 0 ? frame.bpm / 60 / 4 : 0;
      const spin = frame.bpm > 0 ? barsPerSec * frame.beatConfidence + 0.07 * (1 - frame.beatConfidence) : 0.07;
      rotation += frame.dt * (spin + frame.level * 0.16);

      if (frame.beatHit) rings.push({ r: base * 0.9, a: 0.5 + frame.bass * 0.4 });
      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        ring.r += frame.dt * (140 + frame.level * 260);
        ring.a -= frame.dt * 0.85;
        if (ring.a <= 0.01 || ring.r > Math.max(width, height)) rings.splice(i, 1);
      }

      ctx.save();
      ctx.translate(cx, cy);

      // expanding beat rings
      for (const ring of rings) {
        ctx.beginPath();
        ctx.arc(0, 0, ring.r, 0, Math.PI * 2);
        ctx.strokeStyle = white(ring.a * 0.55);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.rotate(rotation);

      const bands = frame.bands;
      const n = bands.length;
      const step = (Math.PI * 2) / (n * 2);

      // Spokes are mirrored left/right so the figure stays symmetric.
      for (let half = 0; half < 2; half++) {
        for (let i = 0; i < n; i++) {
          const v = clamp01(bands[i]);
          const angle = half === 0 ? i * step : -i * step;
          const len = Math.max(2, v * maxLen * (0.8 + core * 0.5));
          const r0 = base + core * base * 0.14;
          const x0 = Math.cos(angle) * r0;
          const y0 = Math.sin(angle) * r0;
          const x1 = Math.cos(angle) * (r0 + len);
          const y1 = Math.sin(angle) * (r0 + len);

          const grad = ctx.createLinearGradient(x0, y0, x1, y1);
          grad.addColorStop(0, white(0.16 + v * 0.2));
          grad.addColorStop(1, white(0.55 + v * 0.45));
          ctx.strokeStyle = grad;
          ctx.lineWidth = Math.max(1.1, (Math.PI * 2 * r0) / (n * 2) * 0.62);
          ctx.lineCap = 'round';
          ctx.shadowColor = white(v * 0.5);
          ctx.shadowBlur = 8 + v * 22;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          // Inward echo on every third spoke only — drawing all of them fills
          // the disc inside the ring with a muddy grey band.
          ctx.shadowBlur = 0;
          if (i % 3 === 0) {
            const inner = r0 - Math.max(1, v * base * 0.3);
            ctx.strokeStyle = white(0.06 + v * 0.16);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(Math.cos(angle) * (r0 - 4), Math.sin(angle) * (r0 - 4));
            ctx.lineTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
            ctx.stroke();
          }
        }
      }
      ctx.shadowBlur = 0;

      // core — a tight pulse rather than a broad wash
      const coreR = base * (0.34 + core * 0.14);
      const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, coreR * 1.9);
      halo.addColorStop(0, white(0.2 + core * 0.34));
      halo.addColorStop(0.45, white(0.05 + core * 0.09));
      halo.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, coreR * 1.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, coreR, 0, Math.PI * 2);
      ctx.strokeStyle = white(0.3 + core * 0.5);
      ctx.lineWidth = 1;
      ctx.stroke();

      // Base ring last, so it stays a crisp hairline over the echoes.
      ctx.beginPath();
      ctx.arc(0, 0, base, 0, Math.PI * 2);
      ctx.strokeStyle = white(0.16 + core * 0.14);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.restore();
    },
  };
}
