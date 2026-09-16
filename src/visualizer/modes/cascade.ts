import type { AudioFrame } from '../../audio/types';
import { clamp01, white } from '../draw';
import type { Surface, Visualizer } from '../types';

const SCROLL_BASE = 96; // px/sec — fast enough to fill the stage in a few seconds

/**
 * Spectrogram waterfall. Each frame writes one smooth row of the spectrum at
 * the bottom and scrolls the history upward, fading rows out as they climb, so
 * you can see the shape of the track drifting away.
 */
export function createCascade(): Visualizer {
  let buffer: HTMLCanvasElement | null = null;
  let bctx: CanvasRenderingContext2D | null = null;
  let bw = 0;
  let bh = 0;
  let carry = 0;
  let primed = false;
  let colorMode = false;

  /**
   * Classic spectrogram heat ramp: black → indigo → magenta → amber → white.
   * The only place in ONYX that emits a hue, and only when explicitly asked.
   */
  const HEAT: Array<[number, number, number]> = [
    [4, 6, 18],
    [38, 18, 92],
    [124, 26, 118],
    [206, 62, 74],
    [244, 148, 46],
    [255, 240, 200],
  ];

  function heat(v: number): string {
    const t = clamp01(v) * (HEAT.length - 1);
    const i = Math.min(HEAT.length - 2, Math.floor(t));
    const f = t - i;
    const a = HEAT[i];
    const b = HEAT[i + 1];
    const r = Math.round(a[0] + (b[0] - a[0]) * f);
    const g = Math.round(a[1] + (b[1] - a[1]) * f);
    const bl = Math.round(a[2] + (b[2] - a[2]) * f);
    return `rgba(${r},${g},${bl},${clamp01(v * 1.25).toFixed(3)})`;
  }

  function ensureBuffer(width: number, height: number): void {
    const w = Math.max(64, Math.round(width));
    const h = Math.max(64, Math.round(height));
    if (buffer && bw === w && bh === h) return;
    const next = document.createElement('canvas');
    next.width = w;
    next.height = h;
    const nctx = next.getContext('2d');
    if (!nctx) return;
    if (buffer) nctx.drawImage(buffer, 0, 0, w, h);
    buffer = next;
    bctx = nctx;
    bw = w;
    bh = h;
  }

  /** Builds a continuous left-to-right gradient from the band values. */
  function rowGradient(ctx: CanvasRenderingContext2D, bands: Float32Array, w: number): CanvasGradient {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    const n = bands.length;
    for (let i = 0; i < n; i++) {
      // Gamma below 1 lifts quiet detail without blowing out the loud bands.
      // Real music has energy in every band, so a gentle curve turns the whole
      // frame into a grey wash. Only genuinely loud content should light up.
      // The palette carries more of that separation, so it needs less gamma.
      const v = clamp01(Math.pow(bands[i], colorMode ? 2.1 : 3.2)) * 0.98;
      g.addColorStop(i / (n - 1), colorMode ? heat(v) : white(v));
    }
    return g;
  }

  return {
    id: 'cascade',
    name: 'Cascade',
    blurb: 'Scrolling spectrogram — the track’s shape over time',
    supportsColor: true,

    configure(options) {
      if (options.colorMode === colorMode) return;
      colorMode = options.colorMode;
      // The history was painted in the other palette; start it over.
      buffer = null;
      bctx = null;
      bw = 0;
      bh = 0;
      primed = false;
    },

    init() {
      buffer = null;
      bctx = null;
      bw = 0;
      bh = 0;
      carry = 0;
      primed = false;
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      ensureBuffer(width, height);
      if (!buffer || !bctx) return;

      // Seed the whole history with the first row so a mode switch never shows
      // a hard edge creeping up from the bottom.
      if (!primed) {
        primed = true;
        bctx.globalCompositeOperation = 'source-over';
        bctx.fillStyle = rowGradient(bctx, frame.bands, bw);
        bctx.fillRect(0, 0, bw, bh);
      }

      // Scroll by whole pixels only; fractional scrolls smear the history.
      carry += frame.dt * (SCROLL_BASE + frame.level * 60);
      const shift = Math.floor(carry);
      carry -= shift;

      if (shift > 0) {
        // The buffer is never faded in place: repeatedly multiplying an 8-bit
        // alpha channel stalls at a fixed residue and freezes into a static
        // haze. Age is expressed purely by the composite gradient below, and
        // old rows simply scroll off the top.
        bctx.globalCompositeOperation = 'copy';
        bctx.drawImage(buffer, 0, -shift);
        bctx.globalCompositeOperation = 'source-over';

        bctx.clearRect(0, bh - shift, bw, shift);
        bctx.fillStyle = rowGradient(bctx, frame.bands, bw);
        bctx.fillRect(0, bh - shift, bw, shift);
      }

      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(buffer, 0, 0, width, height);

      // Depth: pull older rows into black so the fill front is never a visible
      // edge, however long the mode has been running.
      const depth = ctx.createLinearGradient(0, 0, 0, height);
      depth.addColorStop(0, 'rgba(0,0,0,1)');
      depth.addColorStop(0.3, 'rgba(0,0,0,0.94)');
      depth.addColorStop(0.62, 'rgba(0,0,0,0.6)');
      depth.addColorStop(0.88, 'rgba(0,0,0,0.14)');
      depth.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = depth;
      ctx.fillRect(0, 0, width, height);

      // Live edge: the current spectrum, drawn as a lit contour along the bottom.
      const bands = frame.bands;
      const n = bands.length;
      const colW = width / n;
      ctx.save();
      ctx.shadowColor = white(0.45);
      ctx.shadowBlur = 14 + frame.level * 26;
      ctx.beginPath();
      ctx.moveTo(0, height - 1);
      for (let i = 0; i < n; i++) {
        const v = clamp01(bands[i]);
        ctx.lineTo(i * colW + colW / 2, height - 2 - v * height * 0.16);
      }
      ctx.lineTo(width, height - 1);
      ctx.strokeStyle = white(0.5 + frame.level * 0.45);
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // side vignette
      const edge = ctx.createLinearGradient(0, 0, width, 0);
      edge.addColorStop(0, 'rgba(0,0,0,0.9)');
      edge.addColorStop(0.07, 'rgba(0,0,0,0)');
      edge.addColorStop(0.93, 'rgba(0,0,0,0)');
      edge.addColorStop(1, 'rgba(0,0,0,0.9)');
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, width, height);
    },

    dispose() {
      buffer = null;
      bctx = null;
    },
  };
}
