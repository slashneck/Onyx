import type { ImportResult, TrackEdits } from '@shared/types';
import { buildDemoLibrary } from './demoLibrary';
import { audio, engine, usePlayer } from './state/player';

/**
 * Automation surface for the screenshot/verification harness. Only installed
 * when the main process was started with ONYX_AUTOMATION set, so normal runs
 * expose nothing.
 */
export function installDebugApi(): void {
  const test = (window as unknown as { onyxTest?: { automation?: boolean } }).onyxTest;
  if (!test?.automation) return;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** Measures what the canvas actually painted. */
  function canvasStats() {
    const canvas = document.querySelector<HTMLCanvasElement>('canvas.viz-canvas');
    if (!canvas) return { found: false, litRatio: 0, meanLuma: 0, maxLuma: 0 };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { found: false, litRatio: 0, meanLuma: 0, maxLuma: 0 };
    const w = canvas.width;
    const h = canvas.height;
    const data = ctx.getImageData(0, 0, w, h).data;
    let lit = 0;
    let sum = 0;
    let max = 0;
    let samples = 0;
    // Sample every 4th pixel on both axes — enough signal, far cheaper.
    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const i = (y * w + x) * 4;
        const a = data[i + 3] / 255;
        const luma = ((data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255) * a;
        if (luma > 0.02) lit++;
        sum += luma;
        if (luma > max) max = luma;
        samples++;
      }
    }
    return {
      found: true,
      litRatio: samples ? lit / samples : 0,
      meanLuma: samples ? sum / samples : 0,
      maxLuma: max,
    };
  }

  const api = {
    /** Mean luminance per horizontal band, top to bottom. */
    profile(rows = 12) {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas.viz-canvas');
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return [];
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const out: number[] = [];
      for (let r = 0; r < rows; r++) {
        const y = Math.floor((r / rows) * canvas.height);
        let sum = 0;
        let n = 0;
        for (let x = 0; x < canvas.width; x += 8) {
          const i = (y * canvas.width + x) * 4;
          sum += ((data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255) * (data[i + 3] / 255);
          n++;
        }
        out.push(Number((sum / n).toFixed(4)));
      }
      return out;
    },

    reset() {
      usePlayer.getState().clearLibrary();
    },

    /**
     * Replaces the library with the fictional demo set, backed by real
     * synthesized audio so playback and analysis are genuine.
     */
    async loadDemoLibrary(paths: string[]) {
      const sources = await window.onyx.importPaths(paths);
      const demo = buildDemoLibrary(sources.tracks);
      if (!demo.length) return 0;
      usePlayer.getState().setLibrary(demo);
      return demo.length;
    },

    async importAndPlay(paths: string[]) {
      const result = await window.onyx.importPaths(paths);
      usePlayer.getState().addImported(result);
      if (result.tracks[0]) usePlayer.getState().playTrack(result.tracks[0].id);
      return result.tracks.length;
    },

    library() {
      return usePlayer.getState().library;
    },

    /** Scalar snapshot of the current analysis frame. */
    frame() {
      const f = engine.lastFrame;
      let bandsMax = 0;
      for (let i = 0; i < f.bands.length; i++) if (f.bands[i] > bandsMax) bandsMax = f.bands[i];
      return {
        silent: f.silent,
        playing: f.playing,
        level: Number(f.level.toFixed(4)),
        loudness: Number(f.loudness.toFixed(4)),
        bass: Number(f.bass.toFixed(4)),
        mid: Number(f.mid.toFixed(4)),
        treble: Number(f.treble.toFixed(4)),
        bandsMax: Number(bandsMax.toFixed(4)),
        bpm: Number(f.bpm.toFixed(2)),
        beatConfidence: Number(f.beatConfidence.toFixed(3)),
      };
    },

    playById(id: string) {
      usePlayer.getState().playTrack(id);
    },

    removeById(id: string) {
      usePlayer.getState().removeTrack(id);
    },

    applyEdits(id: string, edits: TrackEdits) {
      usePlayer.getState().applyEdits(id, edits);
    },

    addImported(result: ImportResult) {
      return usePlayer.getState().addImported(result).length;
    },

    setMode(id: string) {
      usePlayer.getState().setVisualizer(id);
    },
    seek(seconds: number) {
      usePlayer.getState().seek(seconds);
    },
    setState(patch: { volume?: number; shuffle?: boolean; repeat?: 'off' | 'all' | 'one' }) {
      const s = usePlayer.getState();
      if (typeof patch.volume === 'number') s.setVolume(patch.volume);
      if (patch.shuffle !== undefined && patch.shuffle !== s.shuffle) s.toggleShuffle();
      if (patch.repeat) {
        while (usePlayer.getState().repeat !== patch.repeat) usePlayer.getState().cycleRepeat();
      }
    },
    settings() {
      const s = usePlayer.getState();
      return {
        visualizerId: s.visualizerId,
        volume: Number(s.volume.toFixed(3)),
        shuffle: s.shuffle,
        repeat: s.repeat,
        sidebarVisible: s.sidebarVisible,
      };
    },
    setColorMode(on: boolean) {
      if (usePlayer.getState().colorMode !== on) usePlayer.getState().toggleColorMode();
    },
    setImmersive(on: boolean) {
      usePlayer.getState().setImmersive(on);
    },
    setView(view: 'library' | 'queue') {
      usePlayer.getState().setView(view);
    },
    setSidebar(visible: boolean) {
      usePlayer.getState().setSidebar(visible);
    },
    setSearch(query: string) {
      usePlayer.getState().setSearch(query);
    },
    pause() {
      usePlayer.getState().pause();
    },

    /**
     * Watches the tempo estimator settle and reports what it converged on —
     * the synthetic test tracks have a known BPM, so this is checkable.
     */
    async tempo(seconds = 12) {
      const sleepMs = 250;
      const steps = Math.max(1, Math.round((seconds * 1000) / sleepMs));
      const readings: Array<{ bpm: number; confidence: number }> = [];
      for (let i = 0; i < steps; i++) {
        await sleep(sleepMs);
        const f = engine.lastFrame;
        readings.push({ bpm: Number(f.bpm.toFixed(2)), confidence: Number(f.beatConfidence.toFixed(3)) });
      }
      const settled = readings.slice(-8).filter((r) => r.bpm > 0);
      const avg = settled.length ? settled.reduce((a, r) => a + r.bpm, 0) / settled.length : 0;
      const f = engine.lastFrame;
      return {
        settledBpm: Number(avg.toFixed(2)),
        confidence: Number(f.beatConfidence.toFixed(3)),
        beatPhase: Number(f.beatPhase.toFixed(3)),
        centroid: Number(f.centroid.toFixed(3)),
        stereoWidth: Number(f.stereoWidth.toFixed(3)),
        loudness: Number(f.loudness.toFixed(3)),
        peakL: Number(f.peakL.toFixed(3)),
        peakR: Number(f.peakR.toFixed(3)),
        silent: f.silent,
        trail: readings.slice(-6),
      };
    },

    /**
     * Watches the analyser for ~1s and reports whether the audio data is
     * actually moving, plus what the canvas painted.
     */
    async sample() {
      const startBeats = engine.beatCount;
      const levels: number[] = [];
      const basses: number[] = [];
      for (let i = 0; i < 60; i++) {
        const f = engine.lastFrame;
        levels.push(f.level);
        basses.push(f.bass);
        await sleep(16);
      }
      const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
      const spread = (a: number[]) => Math.max(...a) - Math.min(...a);
      return {
        playing: usePlayer.getState().playing,
        avgLevel: Number(avg(levels).toFixed(4)),
        levelSpread: Number(spread(levels).toFixed(4)),
        avgBass: Number(avg(basses).toFixed(4)),
        bassSpread: Number(spread(basses).toFixed(4)),
        beatsInWindow: engine.beatCount - startBeats,
        canvas: canvasStats(),
      };
    },

    report() {
      const s = usePlayer.getState();
      const el = document.querySelector('audio') ?? audio;
      return {
        error: s.error,
        audio: {
          src: audio.src.slice(0, 90),
          readyState: audio.readyState,
          networkState: audio.networkState,
          paused: audio.paused,
          currentTime: Number((audio.currentTime || 0).toFixed(2)),
          mediaError: audio.error ? { code: audio.error.code, message: audio.error.message } : null,
          sameElement: el === audio,
        },
        libraryCount: s.library.length,
        queueCount: s.queue.length,
        currentTitle: s.library.find((t) => t.id === s.currentId)?.title ?? null,
        position: Number(s.position.toFixed(2)),
        duration: Number(s.duration.toFixed(2)),
        playing: s.playing,
        totalBeats: engine.beatCount,
        formats: Array.from(new Set(s.library.map((t) => t.format))),
      };
    },
  };

  (window as unknown as { __onyxDebug: typeof api }).__onyxDebug = api;
}
