import type { AudioFrame } from '../../audio/types';
import { clamp01, fadeTrail, hash, white } from '../draw';
import type { Surface, Visualizer } from '../types';

const MAX_PARTICLES = 800;
const SPRITE_SIZE = 64;

/**
 * A soft white dot, rendered once. Canvas `shadowBlur` is enormously expensive
 * and setting it per particle per frame was what made this mode stutter —
 * blitting a pre-rendered sprite gives the same glow for a fraction of the cost.
 */
function makeSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = SPRITE_SIZE;
  c.height = SPRITE_SIZE;
  const x = c.getContext('2d');
  if (x) {
    const r = SPRITE_SIZE / 2;
    const g = x.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  }
  return c;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  seed: number;
}

/**
 * Particles pushed outward from the centre. Volume feeds the steady emission,
 * beats fire a burst plus a shockwave that shoves everything already in flight.
 */
export function createParticles(): Visualizer {
  const pool: Particle[] = [];
  let sprite: HTMLCanvasElement | null = null;
  let shock = 0;
  let spawnDebt = 0;
  let drift = 0;

  function spawn(cx: number, cy: number, energy: number, burst: boolean, seedBase: number): void {
    if (pool.length >= MAX_PARTICLES) return;
    const angle = hash(seedBase) * Math.PI * 2;
    const speed = (burst ? 190 + energy * 380 : 42 + energy * 190) * (0.55 + hash(seedBase + 7.3) * 0.9);
    const spread = burst ? 1 : 0.7;
    // Start off the centre so the emitter reads as a ring, not a dot.
    const r = burst ? 14 + hash(seedBase + 2.1) * 26 : 10 + hash(seedBase + 3.7) * 42;
    pool.push({
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
      vx: Math.cos(angle) * speed * spread,
      vy: Math.sin(angle) * speed * spread * 0.82,
      life: 0,
      maxLife: (burst ? 1.1 : 1.8) + hash(seedBase + 5.9) * 1.5,
      size: (burst ? 1.5 : 0.9) + hash(seedBase + 11.3) * 2.1,
      seed: seedBase,
    });
  }

  return {
    id: 'particles',
    name: 'Particles',
    blurb: 'Beat-driven particle field with shockwaves',

    init() {
      pool.length = 0;
      shock = 0;
      spawnDebt = 0;
      drift = 0;
      if (!sprite) sprite = makeSprite();
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      // Trails instead of a hard clear — motion reads as light, not shapes.
      fadeTrail(ctx, width, height, 0.19);

      const cx = width / 2;
      const cy = height / 2;
      const energy = clamp01(frame.level * 1.15);
      drift += frame.dt * (0.12 + frame.mid * 0.4);

      if (frame.beatHit) {
        shock = 1;
        const burstCount = Math.round(26 + frame.bass * 120);
        for (let i = 0; i < burstCount; i++) spawn(cx, cy, frame.bass + frame.level * 0.5, true, frame.time * 60 + i * 1.618);
      }
      shock = Math.max(0, shock - frame.dt * 2.6);

      if (frame.playing) {
        spawnDebt += frame.dt * (30 + energy * 320);
        while (spawnDebt >= 1) {
          spawnDebt -= 1;
          spawn(cx, cy, energy, false, frame.time * 97 + pool.length * 0.37 + spawnDebt);
        }
      }

      const damping = Math.pow(0.34, frame.dt);
      const shockForce = shock * 620;

      for (let i = pool.length - 1; i >= 0; i--) {
        const p = pool[i];
        p.life += frame.dt;
        if (p.life >= p.maxLife) {
          pool.splice(i, 1);
          continue;
        }

        if (shock > 0.02) {
          const dx = p.x - cx;
          const dy = p.y - cy;
          const d = Math.hypot(dx, dy) || 1;
          p.vx += (dx / d) * shockForce * frame.dt;
          p.vy += (dy / d) * shockForce * frame.dt;
        }

        // gentle curl so the field never looks like a plain explosion
        const swirl = Math.sin(p.y * 0.006 + drift) * 26 + Math.cos(p.x * 0.005 - drift * 0.7) * 22;
        p.vx += swirl * frame.dt * (0.4 + frame.treble * 1.4);
        p.vy += Math.cos(p.x * 0.006 + drift * 1.2) * 20 * frame.dt;

        p.vx *= damping;
        p.vy *= damping;
        p.x += p.vx * frame.dt;
        p.y += p.vy * frame.dt;

        const t = p.life / p.maxLife;
        const alpha = (1 - t) * (0.25 + energy * 0.75);
        if (alpha <= 0.01) continue;

        const size = p.size * (0.6 + (1 - t) * 0.9) * (1 + frame.treble * 0.7);
        const speed = Math.hypot(p.vx, p.vy);

        if (speed > 90) {
          // streak fast movers so bursts read as motion
          ctx.strokeStyle = white(alpha * 0.75);
          ctx.lineWidth = size * 0.8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.018, p.y - p.vy * 0.018);
          ctx.stroke();
        }

        if (sprite) {
          const r = size * 3.2;
          ctx.globalAlpha = alpha;
          ctx.drawImage(sprite, p.x - r, p.y - r, r * 2, r * 2);
          ctx.globalAlpha = 1;
        }
      }

      // Core bloom — kept tight and dim; a wide halo turns the field into a smudge.
      const coreR = Math.min(width, height) * (0.022 + frame.bass * 0.03 + shock * 0.018);
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 3.2);
      halo.addColorStop(0, white(0.16 + frame.level * 0.3 + shock * 0.24));
      halo.addColorStop(0.32, white(0.04 + frame.level * 0.07));
      halo.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 3.2, 0, Math.PI * 2);
      ctx.fill();

      if (shock > 0.02) {
        ctx.strokeStyle = white(shock * 0.4);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, (1 - shock) * Math.min(width, height) * 0.42 + coreR, 0, Math.PI * 2);
        ctx.stroke();
      }
    },

    dispose() {
      pool.length = 0;
    },
  };
}
