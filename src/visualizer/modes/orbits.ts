import type { AudioFrame } from '../../audio/types';
import { approach, clamp01, hash, white } from '../draw';
import type { Surface, Visualizer } from '../types';

const BODIES = 15;
const TRAIL = 30;

interface Body {
  /** Position along its orbit, radians. */
  theta: number;
  baseSpeed: number;
  /** Orbit geometry, as fractions of the field radius. */
  radius: number;
  tilt: number;
  size: number;
  /** Smoothed band energy driving this body. */
  energy: number;
  trailX: Float32Array;
  trailY: Float32Array;
  trailAt: number;
  trailLen: number;
}

/**
 * A small system of satellites, one per band group. Energy pushes a body
 * outward and speeds it up, so the whole system breathes with the track.
 * Orbits are tilted ellipses, which gives depth without leaving 2D.
 */
export function createOrbits(): Visualizer {
  let bodies: Body[] = [];
  let spin = 0;
  let core = 0;

  function build(): void {
    bodies = Array.from({ length: BODIES }, (_, i) => {
      const t = i / (BODIES - 1);
      return {
        theta: hash(i * 3.7) * Math.PI * 2,
        baseSpeed: 0.16 + (1 - t) * 0.5 + hash(i * 5.1) * 0.1,
        radius: 0.2 + t * 0.78,
        tilt: 0.28 + hash(i * 7.3) * 0.42,
        size: 3.4 - t * 1.6,
        energy: 0,
        trailX: new Float32Array(TRAIL),
        trailY: new Float32Array(TRAIL),
        trailAt: 0,
        trailLen: 0,
      };
    });
  }

  return {
    id: 'orbits',
    name: 'Orbits',
    blurb: 'A satellite per band, orbiting a core that breathes with the bass',

    init() {
      build();
      spin = 0;
      core = 0;
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      if (!bodies.length) build();
      ctx.clearRect(0, 0, width, height);

      const cx = width / 2;
      const cy = height / 2;
      const field = Math.min(width, height) * 0.4;

      core = approach(core, clamp01(frame.bass * 1.2 + frame.beat * 0.4), 0.095, frame.dt);
      spin += frame.dt * (0.1 + frame.level * 0.3);

      const bands = frame.bands;
      const perBody = Math.floor(bands.length / BODIES);

      // orbit guide rings
      for (const b of bodies) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, field * b.radius, field * b.radius * b.tilt, spin * 0.35, 0, Math.PI * 2);
        ctx.strokeStyle = white(0.035 + b.energy * 0.06);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];

        let sum = 0;
        for (let j = 0; j < perBody; j++) sum += bands[i * perBody + j];
        const energy = clamp01(sum / perBody);
        b.energy = approach(b.energy, energy, 0.075, frame.dt);

        // Beats give the whole system a kick forward.
        b.theta += frame.dt * (b.baseSpeed * (1 + b.energy * 1.6) + frame.beat * 1.1);

        const r = field * b.radius * (1 + b.energy * 0.22 + core * 0.06);
        const x = cx + Math.cos(b.theta) * r;
        const y = cy + Math.sin(b.theta) * r * b.tilt;

        b.trailX[b.trailAt] = x;
        b.trailY[b.trailAt] = y;
        b.trailAt = (b.trailAt + 1) % TRAIL;
        b.trailLen = Math.min(TRAIL, b.trailLen + 1);

        // trail
        ctx.beginPath();
        for (let k = b.trailLen - 1; k >= 0; k--) {
          const idx = (b.trailAt - 1 - k + TRAIL * 2) % TRAIL;
          const px = b.trailX[idx];
          const py = b.trailY[idx];
          if (k === b.trailLen - 1) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = white(0.1 + b.energy * 0.3);
        ctx.lineWidth = 1;
        ctx.stroke();

        // body — brighter on the near side of the orbit for a depth cue
        const near = (Math.sin(b.theta) + 1) / 2;
        const size = b.size * (1 + b.energy * 1.5) * (0.75 + near * 0.5);
        const alpha = 0.3 + b.energy * 0.65;

        const glow = ctx.createRadialGradient(x, y, 0, x, y, size * 4);
        glow.addColorStop(0, white(alpha));
        glow.addColorStop(0.3, white(alpha * 0.35));
        glow.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, y, size * 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = white(Math.min(1, alpha + 0.3));
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
      }

      // core
      const coreR = field * (0.055 + core * 0.05);
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 3.6);
      halo.addColorStop(0, white(0.5 + core * 0.5));
      halo.addColorStop(0.28, white(0.1 + core * 0.16));
      halo.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fillStyle = white(0.85);
      ctx.fill();
    },
  };
}
