import type { AudioFrame } from '../../audio/types';
import { approach, clamp01, white } from '../draw';
import type { Surface, Visualizer } from '../types';

const HISTORY = 20;
const POINTS = 320;
/** Frames between stored ribbons — sampling every frame makes a solid smear. */
const STRIDE = 3;

/**
 * A flowing ribbon: the live waveform up front, with the last ~26 frames
 * receding behind it so the sound leaves a wake.
 */
export function createWaveform(): Visualizer {
  const history: Float32Array[] = [];
  const live = new Float32Array(POINTS);
  let cursor = 0;
  let filled = 0;
  let glow = 0;
  let strideCount = 0;

  /** Float samples, so quiet passages keep their shape instead of quantising. */
  function resample(wave: Float32Array, out: Float32Array): void {
    const step = wave.length / POINTS;
    for (let i = 0; i < POINTS; i++) {
      const start = Math.floor(i * step);
      const end = Math.min(wave.length, Math.floor((i + 1) * step));
      let min = 1;
      let max = -1;
      for (let j = start; j < end; j++) {
        const v = wave[j];
        if (v < min) min = v;
        if (v > max) max = v;
      }
      // Signed peak of the window keeps transients instead of averaging them away.
      out[i] = Math.abs(max) >= Math.abs(min) ? max : min;
    }
  }

  return {
    id: 'waveform',
    name: 'Waveform',
    blurb: 'Live waveform trailing its own recent history',

    init() {
      history.length = 0;
      for (let i = 0; i < HISTORY; i++) history.push(new Float32Array(POINTS));
      cursor = 0;
      filled = 0;
      glow = 0;
      strideCount = 0;
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      if (!history.length) this.init?.({ ctx, gl: null, width, height, dpr: 1 });

      ctx.clearRect(0, 0, width, height);
      glow = approach(glow, clamp01(frame.level * 1.1 + frame.beat * 0.5), 0.12, frame.dt);

      resample(frame.wave, live);
      if (strideCount++ % STRIDE === 0) {
        history[cursor].set(live);
        cursor = (cursor + 1) % HISTORY;
        filled = Math.min(HISTORY, filled + 1);
      }

      // The live ribbon sits above centre; history falls away beneath it.
      const baseY = height * 0.3;
      const amp = height * 0.2 * (0.5 + glow * 0.8);
      const padX = Math.max(40, width * 0.05);
      const usable = width - padX * 2;
      const spread = height * 0.62;

      const ribbon = (data: Float32Array, y0: number, scale: number, alpha: number, wide: boolean) => {
        ctx.beginPath();
        for (let i = 0; i < POINTS; i++) {
          const x = padX + (i / (POINTS - 1)) * usable;
          const y = y0 - data[i] * amp * scale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = white(alpha);
        ctx.lineWidth = wide ? 1.9 : 1;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
      };

      // Oldest first so the newest ribbon lands on top of the stack.
      for (let k = filled - 1; k >= 1; k--) {
        const idx = (cursor - 1 - k + HISTORY * 2) % HISTORY;
        const depth = k / HISTORY;
        const alpha = Math.pow(1 - depth, 2.2) * 0.6;
        if (alpha < 0.008) continue;
        ribbon(history[idx], baseY + depth * spread, 1 - depth * 0.55, alpha, false);
      }

      // centre axis, drawn between the history and the live trace
      ctx.fillStyle = white(0.05);
      ctx.fillRect(padX, baseY, usable, 1);

      ctx.shadowColor = white(0.5 + glow * 0.4);
      ctx.shadowBlur = 14 + glow * 30;
      ribbon(live, baseY, 1, 0.95, true);
      ctx.shadowBlur = 0;

      // soft edge falloff so the ribbon fades into the frame
      const edge = ctx.createLinearGradient(0, 0, width, 0);
      edge.addColorStop(0, 'rgba(0,0,0,0.95)');
      edge.addColorStop(0.08, 'rgba(0,0,0,0)');
      edge.addColorStop(0.92, 'rgba(0,0,0,0)');
      edge.addColorStop(1, 'rgba(0,0,0,0.95)');
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, width, height);
    },
  };
}
