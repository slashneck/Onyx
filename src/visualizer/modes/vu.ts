import type { AudioFrame } from '../../audio/types';
import { clamp, clamp01, white } from '../draw';
import type { Surface, Visualizer } from '../types';

/**
 * A pair of analogue VU meters. Unlike every other mode here this one isn't
 * spectrum-shaped at all — it's an instrument, driven by per-channel loudness
 * with a real spring-and-damper needle rather than a smoothed value.
 */
export function createVU(): Visualizer {
  // needle state per channel: angle and angular velocity
  const angle = [0, 0];
  const vel = [0, 0];
  const peak = [0, 0];
  const peakHold = [0, 0];

  const SWING = Math.PI * 0.62; // full-scale sweep
  const STIFFNESS = 190;
  const DAMPING = 17;

  function drawMeter(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    a: number,
    peakLit: number,
    label: string,
  ): void {
    const start = -Math.PI / 2 - SWING / 2;

    // instrument body — without it the needle floats in space
    const panelX = cx - radius * 1.18;
    const panelY = cy - radius * 1.2;
    const panelW = radius * 2.36;
    const panelH = radius * 1.78;
    ctx.beginPath();
    ctx.roundRect(panelX, panelY, panelW, panelH, radius * 0.09);
    const face = ctx.createLinearGradient(0, panelY, 0, panelY + panelH);
    face.addColorStop(0, 'rgba(255,255,255,0.045)');
    face.addColorStop(1, 'rgba(255,255,255,0.012)');
    ctx.fillStyle = face;
    ctx.fill();
    ctx.strokeStyle = white(0.13);
    ctx.lineWidth = 1;
    ctx.stroke();

    // face
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start - 0.12, start + SWING + 0.12);
    ctx.strokeStyle = white(0.14);
    ctx.lineWidth = 1;
    ctx.stroke();

    // scale ticks, denser and brighter past 0 dB
    const ticks = 22;
    for (let i = 0; i <= ticks; i++) {
      const t = i / ticks;
      const ta = start + t * SWING;
      const major = i % 3 === 0;
      const overload = t > 0.72;
      const len = major ? radius * 0.13 : radius * 0.075;
      const r0 = radius - len;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ta) * r0, cy + Math.sin(ta) * r0);
      ctx.lineTo(cx + Math.cos(ta) * radius, cy + Math.sin(ta) * radius);
      ctx.strokeStyle = white(overload ? 0.55 : major ? 0.34 : 0.16);
      ctx.lineWidth = major ? 1.6 : 1;
      ctx.stroke();
    }

    // arc under the overload region
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.985, start + SWING * 0.72, start + SWING);
    ctx.strokeStyle = white(0.5);
    ctx.lineWidth = 2;
    ctx.stroke();

    // needle
    const na = start + clamp01(a) * SWING;
    const pivotR = radius * 0.055;
    const tipR = radius * 0.9;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(na) * pivotR, cy + Math.sin(na) * pivotR);
    ctx.lineTo(cx + Math.cos(na) * tipR, cy + Math.sin(na) * tipR);
    ctx.strokeStyle = white(0.95);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.shadowColor = white(0.5);
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // pivot cap
    ctx.beginPath();
    ctx.arc(cx, cy, pivotR, 0, Math.PI * 2);
    ctx.fillStyle = white(0.8);
    ctx.fill();

    // peak lamp
    ctx.beginPath();
    ctx.arc(cx + radius * 0.74, cy - radius * 0.52, radius * 0.038, 0, Math.PI * 2);
    ctx.fillStyle = white(0.1 + peakLit * 0.9);
    if (peakLit > 0.02) {
      ctx.shadowColor = white(peakLit * 0.9);
      ctx.shadowBlur = 16 * peakLit;
    }
    ctx.fill();
    ctx.shadowBlur = 0;

    // channel label
    ctx.fillStyle = white(0.4);
    ctx.font = `600 ${Math.round(radius * 0.1)}px "Inter", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, cy + radius * 0.34);

    ctx.fillStyle = white(0.22);
    ctx.font = `500 ${Math.round(radius * 0.072)}px "Inter", system-ui, sans-serif`;
    ctx.fillText('VU', cx, cy + radius * 0.5);
  }

  return {
    id: 'vu',
    name: 'VU',
    blurb: 'Stereo analogue meters with real needle ballistics',

    init() {
      angle[0] = angle[1] = 0;
      vel[0] = vel[1] = 0;
      peak[0] = peak[1] = 0;
      peakHold[0] = peakHold[1] = 0;
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      ctx.clearRect(0, 0, width, height);

      // The engine already applies true VU ballistics (300 ms to 99%), so the
      // needle only has to add the mechanical overshoot a real movement has.
      const targets = [frame.levelL, frame.levelR];
      // Peak lamps run off the peak programme reading, not the needle position:
      // a VU averages transients away, which is exactly what a peak lamp is for.
      const peaks = [frame.peakL, frame.peakR];
      const dt = Math.min(0.033, frame.dt);

      for (let i = 0; i < 2; i++) {
        const target = clamp01(Math.pow(targets[i], 0.62));
        const accel = (target - angle[i]) * STIFFNESS - vel[i] * DAMPING;
        vel[i] += accel * dt;
        angle[i] = clamp(angle[i] + vel[i] * dt, 0, 1.06);

        if (peaks[i] > 0.92) peakHold[i] = 1;
        peakHold[i] = Math.max(0, peakHold[i] - dt * 1.6);
        peak[i] = peakHold[i];
      }

      // Two panels side by side span ~4.9 radii; keep them inside the frame.
      const radius = Math.min(width * 0.185, height * 0.4);
      const gap = radius * 1.26;
      // The pivot sits low in the body, so centre on the panel, not the pivot.
      const cy = height * 0.5 + radius * 0.2;

      drawMeter(ctx, width / 2 - gap, cy, radius, angle[0], peak[0], 'L');
      drawMeter(ctx, width / 2 + gap, cy, radius, angle[1], peak[1], 'R');
    },
  };
}
