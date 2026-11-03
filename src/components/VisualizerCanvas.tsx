import { useEffect, useRef } from 'react';
import { engine, usePlayer } from '../state/player';
import { getVisualizer } from '../visualizer/registry';
import type { Surface, Visualizer, VisualizerOptions } from '../visualizer/types';

function sameOptions(a: VisualizerOptions, b: VisualizerOptions): boolean {
  return (Object.keys(a) as Array<keyof VisualizerOptions>).every((key) => a[key] === b[key]);
}

/**
 * Owns the canvases and the single rAF loop. It resolves the active mode from
 * the registry and hands it a surface plus the live audio frame — the modes
 * never see React or the player.
 *
 * There are two canvases because a canvas can only ever have one kind of
 * context: 2D modes draw on one and WebGL modes on the other.
 */
export function VisualizerCanvas({
  modeId,
  options,
  paused,
}: {
  modeId: string;
  options: VisualizerOptions;
  /** A view is covering the canvas, so drawing would be wasted work. */
  paused: boolean;
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const modeIdRef = useRef(modeId);
  modeIdRef.current = modeId;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = canvasRef.current;
    const glCanvas = glCanvasRef.current;
    if (!canvas || !glCanvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let raf = 0;
    let active: Visualizer | null = null;
    let activeId = '';
    let activeOptions = optionsRef.current;
    /** A mode that threw is left dark until the user moves to another one. */
    let brokenId = '';
    let gl: WebGL2RenderingContext | null = null;
    let glTried = false;
    let needsGl = false;
    let surface: Surface = { ctx, gl: null, width: 0, height: 0, dpr: 1 };

    const getGl = (): WebGL2RenderingContext | null => {
      if (!glTried) {
        glTried = true;
        gl = glCanvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
      }
      return gl;
    };

    const resize = (): boolean => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return false;
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      const changed = canvas.width !== pw || canvas.height !== ph;
      if (changed) {
        canvas.width = pw;
        canvas.height = ph;
        glCanvas.width = pw;
        glCanvas.height = ph;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      surface = { ctx, gl: needsGl ? getGl() : null, width: w, height: h, dpr };
      return changed;
    };

    const swapMode = (id: string) => {
      if (activeId === id && active) return;
      active?.dispose?.();
      const entry = getVisualizer(id);
      needsGl = Boolean(entry.gl);
      active = entry.create();
      activeId = id;
      brokenId = '';
      resize();
      glCanvas.style.display = needsGl && surface.gl ? 'block' : 'none';
      ctx.setTransform(surface.dpr, 0, 0, surface.dpr, 0, 0);
      ctx.clearRect(0, 0, surface.width, surface.height);
      activeOptions = optionsRef.current;
      try {
        active.configure?.(activeOptions);
        if (!needsGl || surface.gl) active.init?.(surface);
      } catch (err) {
        console.error(`[onyx] visualizer "${id}" failed to start`, err);
        brokenId = id;
      }
    };

    // The driver can drop a GL context at any time; modes rebuild from scratch.
    const onContextLost = (e: Event) => e.preventDefault();
    const onContextRestored = () => {
      if (needsGl) active?.init?.(surface);
    };
    glCanvas.addEventListener('webglcontextlost', onContextLost);
    glCanvas.addEventListener('webglcontextrestored', onContextRestored);

    const observer = new ResizeObserver(() => {
      if (!resize() || !active) return;
      if (active.resize) active.resize(surface);
      else active.init?.(surface);
    });
    observer.observe(canvas);
    resize();
    swapMode(modeIdRef.current);

    const noGlMessage = () => {
      ctx.clearRect(0, 0, surface.width, surface.height);
      ctx.font = '500 13px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillText('This visual needs graphics acceleration, which is not available.', surface.width / 2, surface.height / 2);
    };

    const loop = () => {
      raf = requestAnimationFrame(loop);
      swapMode(modeIdRef.current);
      if (!active) return;

      const nextOptions = optionsRef.current;
      if (!sameOptions(nextOptions, activeOptions)) {
        activeOptions = nextOptions;
        active.configure?.(activeOptions);
      }

      // Read even while hidden: the analysis keeps its history and the test
      // harness can always see it.
      const frame = engine.read(usePlayer.getState().playing);
      if (pausedRef.current || brokenId === activeId) return;
      if (needsGl && !surface.gl) {
        noGlMessage();
        return;
      }
      if (surface.gl?.isContextLost()) return;

      try {
        active.draw(surface, frame);
      } catch (err) {
        // A broken mode must not take the whole app down with it.
        console.error(`[onyx] visualizer "${activeId}" failed`, err);
        ctx.clearRect(0, 0, surface.width, surface.height);
        brokenId = activeId;
      }
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      glCanvas.removeEventListener('webglcontextlost', onContextLost);
      glCanvas.removeEventListener('webglcontextrestored', onContextRestored);
      active?.dispose?.();
    };
  }, []);

  return (
    <>
      <canvas ref={glCanvasRef} className="viz-canvas-gl" />
      <canvas ref={canvasRef} className="viz-canvas" />
    </>
  );
}
