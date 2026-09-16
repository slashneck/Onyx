import { activeLyricIndex, type LyricLine } from '@shared/types';
import type { AudioFrame } from '../../audio/types';
import { clamp01, white } from '../draw';
import type { Surface, Visualizer, VisualizerOptions } from '../types';

/**
 * Timed lyrics, in the style people expect from a streaming app: the line being
 * sung is bright and large, neighbours fall away above and below, and the stack
 * glides rather than jumping.
 *
 * Unlike the other modes this one follows `frame.position` rather than the
 * spectrum — the audio analysis is used only for the subtle pulse on the
 * active line, so it stays alive between lines.
 */
export function createLyrics(): Visualizer {
  let lines: LyricLine[] = [];
  let title = '';
  /** Smoothed scroll offset, in "line index" units. */
  let scroll = 0;
  let lastIndex = -2;
  let sinceChange = 0;
  /** Cached wrapped text per line, keyed by width. */
  let wrapCache = new Map<number, string[]>();
  let wrapWidth = 0;

  function wrap(ctx: CanvasRenderingContext2D, index: number, maxWidth: number): string[] {
    if (wrapWidth !== maxWidth) {
      wrapCache = new Map();
      wrapWidth = maxWidth;
    }
    const cached = wrapCache.get(index);
    if (cached) return cached;

    const text = lines[index]?.text ?? '';
    if (!text) {
      wrapCache.set(index, ['']);
      return [''];
    }
    const words = text.split(/\s+/);
    const out: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth || !current) current = candidate;
      else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
    wrapCache.set(index, out);
    return out;
  }

  function drawEmpty(ctx: CanvasRenderingContext2D, width: number, height: number, message: string, hint: string): void {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 15px "Inter", "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = white(0.5);
    ctx.fillText(message, width / 2, height / 2 - 14);
    ctx.font = `400 12.5px "Inter", "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = white(0.26);
    ctx.fillText(hint, width / 2, height / 2 + 14);
  }

  return {
    id: 'lyrics',
    name: 'Lyrics',
    blurb: 'Timed lyrics that follow the track, line by line',

    configure(options: VisualizerOptions) {
      if (options.lyrics !== lines) {
        lines = options.lyrics;
        wrapCache = new Map();
        lastIndex = -2;
        scroll = 0;
      }
      title = options.trackTitle;
    },

    init() {
      scroll = 0;
      lastIndex = -2;
      sinceChange = 0;
      wrapCache = new Map();
      wrapWidth = 0;
    },

    draw({ ctx, width, height }: Surface, frame: AudioFrame) {
      ctx.clearRect(0, 0, width, height);

      if (!lines.length) {
        drawEmpty(
          ctx,
          width,
          height,
          title ? 'No timed lyrics for this track' : 'Nothing playing',
          title ? 'Add them in the track editor — Lyrics tab' : 'Load a track to see its lyrics here',
        );
        return;
      }

      const index = activeLyricIndex(lines, frame.position);
      if (index !== lastIndex) {
        lastIndex = index;
        sinceChange = 0;
      } else {
        sinceChange += frame.dt;
      }

      // Ease toward the active line instead of snapping to it.
      const target = index < 0 ? -0.6 : index;
      scroll += (target - scroll) * Math.min(1, frame.dt * 6.5);

      const centerY = height * 0.5;
      const lineGap = Math.max(46, Math.min(78, height * 0.085));
      const maxWidth = width * 0.72;
      const activeSize = Math.max(24, Math.min(40, width * 0.028));
      const idleSize = activeSize * 0.78;

      // A gentle pop right after a line changes, nudged by the music.
      const pop = Math.exp(-sinceChange * 5) * (0.35 + frame.level * 0.5);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const visible = Math.ceil(height / lineGap) + 2;
      const first = Math.max(0, Math.round(scroll) - visible);
      const last = Math.min(lines.length - 1, Math.round(scroll) + visible);

      for (let i = first; i <= last; i++) {
        const offset = i - scroll;
        const distance = Math.abs(offset);
        const isActive = i === index;

        // Fade and shrink with distance from the centre.
        const fade = clamp01(1 - distance / 3.4);
        if (fade <= 0.01) continue;
        const alpha = isActive ? 0.98 : 0.1 + fade * 0.34;
        const size = isActive ? activeSize * (1 + pop * 0.06) : idleSize * (0.9 + fade * 0.1);

        ctx.font = `${isActive ? 600 : 500} ${size.toFixed(1)}px "Inter", "Segoe UI", system-ui, sans-serif`;
        const rows = wrap(ctx, i, maxWidth);
        const rowGap = size * 1.22;
        // Centre multi-row lines on their own slot.
        const blockTop = centerY + offset * lineGap - ((rows.length - 1) * rowGap) / 2;

        for (let r = 0; r < rows.length; r++) {
          const y = blockTop + r * rowGap;
          if (y < -rowGap || y > height + rowGap) continue;
          if (isActive) {
            ctx.shadowColor = white(0.4 + frame.level * 0.35);
            ctx.shadowBlur = 22 + pop * 26;
          }
          ctx.fillStyle = white(alpha);
          ctx.fillText(rows[r], width / 2, y);
          ctx.shadowBlur = 0;
        }
      }

      // Top and bottom falloff so lines dissolve at the edges.
      const veil = ctx.createLinearGradient(0, 0, 0, height);
      veil.addColorStop(0, 'rgba(0,0,0,0.95)');
      veil.addColorStop(0.22, 'rgba(0,0,0,0)');
      veil.addColorStop(0.78, 'rgba(0,0,0,0)');
      veil.addColorStop(1, 'rgba(0,0,0,0.95)');
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, width, height);

      // Progress toward the next line, as a thin bar under the active one.
      if (index >= 0 && index < lines.length) {
        const start = lines[index].time;
        const end = index + 1 < lines.length ? lines[index + 1].time : start + 4;
        const span = Math.max(0.35, end - start);
        const progress = clamp01((frame.position - start) / span);
        const barW = width * 0.16;
        const barX = (width - barW) / 2;
        const barY = centerY + lineGap * 0.62;
        ctx.fillStyle = white(0.1);
        ctx.fillRect(barX, barY, barW, 1.5);
        ctx.fillStyle = white(0.6);
        ctx.fillRect(barX, barY, barW * progress, 1.5);
      }
    },

    dispose() {
      wrapCache = new Map();
    },
  };
}
