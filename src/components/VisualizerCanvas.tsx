import { useEffect, useRef } from 'react';
import type { LyricLine } from '@shared/types';
import { engine, usePlayer } from '../state/player';
import { getVisualizer } from '../visualizer/registry';
import type { Surface, Visualizer } from '../visualizer/types';

const NO_LYRICS: LyricLine[] = [];

/**
 * Owns the canvas and the single rAF loop. It resolves the active mode from the
 * registry and hands it a surface plus the live audio frame — the modes never
 * see React or the player.
 */
export function VisualizerCanvas({
  modeId,
  colorMode,
  lyrics,
  trackTitle,
}: {
  modeId: string;
  colorMode: boolean;
  lyrics: LyricLine[] | undefined;
  trackTitle: string;
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeIdRef = useRef(modeId);
  modeIdRef.current = modeId;
  const colorRef = useRef(colorMode);
  colorRef.current = colorMode;
  const lyricsRef = useRef(lyrics ?? NO_LYRICS);
  lyricsRef.current = lyrics ?? NO_LYRICS;
  const titleRef = useRef(trackTitle);
  titleRef.current = trackTitle;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let raf = 0;
    let active: Visualizer | null = null;
    let activeId = '';
    let activeColor = colorRef.current;
    let activeLyrics = lyricsRef.current;
    let activeTitle = titleRef.current;
    let surface: Surface = { ctx, width: 0, height: 0, dpr: 1 };

    const options = () => ({
      colorMode: colorRef.current,
      lyrics: lyricsRef.current,
      trackTitle: titleRef.current,
    });

    const resize = (): boolean => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return false;
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        surface = { ctx, width: w, height: h, dpr };
        return true;
      }
      surface = { ctx, width: w, height: h, dpr };
      return false;
    };

    const swapMode = (id: string) => {
      if (activeId === id && active) return;
      active?.dispose?.();
      active = getVisualizer(id).create();
      activeId = id;
      ctx.setTransform(surface.dpr, 0, 0, surface.dpr, 0, 0);
      ctx.clearRect(0, 0, surface.width, surface.height);
      activeColor = colorRef.current;
      activeLyrics = lyricsRef.current;
      activeTitle = titleRef.current;
      active.configure?.(options());
      active.init?.(surface);
    };

    const observer = new ResizeObserver(() => {
      if (resize()) active?.init?.(surface);
    });
    observer.observe(canvas);
    resize();
    swapMode(modeIdRef.current);

    const loop = () => {
      raf = requestAnimationFrame(loop);
      swapMode(modeIdRef.current);
      if (!active) return;
      if (
        colorRef.current !== activeColor ||
        lyricsRef.current !== activeLyrics ||
        titleRef.current !== activeTitle
      ) {
        activeColor = colorRef.current;
        activeLyrics = lyricsRef.current;
        activeTitle = titleRef.current;
        active.configure?.(options());
      }

      const state = usePlayer.getState();
      // The store's position lags by a tick; read the element for lyric timing.
      const frame = engine.read(state.playing);
      try {
        active.draw(surface, frame);
      } catch (err) {
        // A broken mode must not take the whole app down with it.
        console.error(`[onyx] visualizer "${activeId}" failed`, err);
        ctx.clearRect(0, 0, surface.width, surface.height);
        cancelAnimationFrame(raf);
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      active?.dispose?.();
    };
  }, []);

  return <canvas ref={canvasRef} className="viz-canvas" />;
}
