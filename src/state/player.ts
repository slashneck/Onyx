import { create } from 'zustand';
import {
  mergeTrack,
  type ImportResult,
  type PersistedState,
  type RepeatMode,
  type ScanProgress,
  type Track,
  type TrackEdits,
} from '@shared/types';
import { AudioEngine } from '../audio/AudioEngine';
import { DEFAULT_DOT_SCENE } from '../visualizer/dotScenes';
import { DEFAULT_VISUALIZER, getVisualizer } from '../visualizer/registry';

export type LibraryView = 'library' | 'queue';
export type SortKey = 'added' | 'title' | 'artist' | 'album' | 'duration';
export type EditorTab = 'details' | 'lyrics';

const audio = new Audio();
audio.preload = 'auto';
audio.crossOrigin = 'anonymous';
export const engine = new AudioEngine(audio);

export interface PlayerState {
  /** Exactly what was scanned from disk — never mutated by editing. */
  baseLibrary: Track[];
  /** Per-track tag overrides. */
  edits: Record<string, TrackEdits>;
  /** baseLibrary with `edits` applied. Everything in the UI reads this. */
  library: Track[];
  /** Track currently open in the tag editor. */
  editingId: string | null;
  /** Which tab the editor opens on. */
  editorTab: EditorTab;
  /** Mirror edits into a `<file>.onyx.json` beside the audio. */
  writeSidecars: boolean;
  /** Play order — the queue is the source of truth for next/previous. */
  queue: string[];
  currentId: string | null;
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  visualizerId: string;
  colorMode: boolean;
  /** Lyrics mode shows the big cover beside the lyrics. */
  lyricsCoverLayout: boolean;
  dotScene: string;
  dotColor: boolean;
  /** The user's own image for Mirage, from the cover cache. */
  dotImage: string | null;
  sidebarVisible: boolean;
  immersive: boolean;
  fullscreen: boolean;
  view: LibraryView;
  search: string;
  sort: SortKey;
  scan: ScanProgress | null;
  hydrated: boolean;
  watchedFolders: string[];
  error: string | null;

  /* actions */
  setLibrary(tracks: Track[]): void;
  /** Adds scanned tracks together with any edits that travelled with them. */
  addImported(result: ImportResult): Track[];
  openEditor(id: string | null, tab?: EditorTab): void;
  applyEdits(id: string, edits: TrackEdits): void;
  revertEdits(id: string): void;
  setWriteSidecars(on: boolean): void;
  addTracks(tracks: Track[]): void;
  removeTrack(id: string): void;
  clearLibrary(): void;
  playTrack(id: string, contextIds?: string[]): void;
  toggle(): void;
  play(): void;
  pause(): void;
  next(auto?: boolean): void;
  previous(): void;
  seek(seconds: number): void;
  seekBy(delta: number): void;
  setVolume(v: number): void;
  toggleMute(): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
  setVisualizer(id: string): void;
  toggleColorMode(): void;
  setLyricsCoverLayout(on: boolean): void;
  setDotScene(id: string): void;
  toggleDotColor(): void;
  setDotImage(url: string | null): void;
  setSidebar(visible: boolean): void;
  setImmersive(on: boolean): void;
  setFullscreen(on: boolean): void;
  setView(view: LibraryView): void;
  setSearch(q: string): void;
  setSort(key: SortKey): void;
  setScan(p: ScanProgress | null): void;
  enqueue(ids: string[], next?: boolean): void;
  removeFromQueue(id: string): void;
  clearQueue(): void;
  hydrate(state: PersistedState | null): void;
  setError(message: string | null): void;
  _tick(): void;
  _onEnded(): void;
}

/** Recently played ids, newest last — powers `previous()`. */
const history: string[] = [];
let shuffleBag: string[] = [];

function reshuffle(queue: string[], exclude: string | null): void {
  shuffleBag = queue.filter((id) => id !== exclude);
  for (let i = shuffleBag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffleBag[i], shuffleBag[j]] = [shuffleBag[j], shuffleBag[i]];
  }
}

export const usePlayer = create<PlayerState>((set, get) => {
  function trackById(id: string | null): Track | null {
    if (!id) return null;
    return get().library.find((t) => t.id === id) ?? null;
  }

  async function load(id: string, autoplay: boolean): Promise<void> {
    const track = trackById(id);
    if (!track) return;
    engine.ensureGraph();
    if (audio.src !== track.url) {
      audio.src = track.url;
      audio.load();
      // Tempo and onset history describe the outgoing track, not this one.
      engine.resetAnalysis();
    }
    set({ currentId: id, position: 0, duration: track.duration || 0, error: null });
    if (autoplay) {
      try {
        await engine.resume();
        await audio.play();
        // The track can be removed or replaced while play() is still pending.
        if (get().currentId === id) set({ playing: true });
      } catch (err) {
        if (get().currentId === id) {
          set({ playing: false, error: err instanceof Error ? err.message : 'Playback failed' });
        }
      }
    }
  }

  /** Recomputes the merged library after base tracks or edits change. */
  function merged(base: Track[], edits: Record<string, TrackEdits>): Track[] {
    return base.map((t) => mergeTrack(t, edits[t.id]));
  }

  /**
   * Mirrors a track's edits into a sidecar beside the audio file. Best effort —
   * a read-only folder must never make an edit look like it failed, since the
   * edit is already saved in the app's own state.
   */
  async function persistSidecar(id: string, edits: TrackEdits): Promise<void> {
    if (!get().writeSidecars) return;
    const track = get().baseLibrary.find((t) => t.id === id);
    if (!track) return;
    try {
      const res = await window.onyx.writeSidecar({ path: track.path, edits, duration: track.duration });
      if (!res.ok && res.reason && res.reason !== 'cancelled') {
        set({ error: `Saved in ONYX, but could not write metadata next to the file: ${res.reason}` });
      }
    } catch {
      /* the edit is safe in app state regardless */
    }
  }

  return {
    baseLibrary: [],
    edits: {},
    library: [],
    editingId: null,
    editorTab: 'details',
    writeSidecars: true,
    queue: [],
    currentId: null,
    playing: false,
    position: 0,
    duration: 0,
    volume: 0.85,
    muted: false,
    shuffle: false,
    repeat: 'off',
    visualizerId: DEFAULT_VISUALIZER,
    colorMode: false,
    lyricsCoverLayout: true,
    dotScene: DEFAULT_DOT_SCENE,
    dotColor: true,
    dotImage: null,
    sidebarVisible: true,
    immersive: false,
    fullscreen: false,
    view: 'library',
    search: '',
    sort: 'added',
    scan: null,
    hydrated: false,
    watchedFolders: [],
    error: null,

    setLibrary(tracks) {
      set({ baseLibrary: tracks, library: merged(tracks, get().edits), queue: tracks.map((t) => t.id) });
      reshuffle(get().queue, get().currentId);
    },

    addImported(result) {
      const incoming = result?.tracks ?? [];
      if (!incoming.length) return [];
      const { baseLibrary, queue, edits } = get();
      const known = new Set(baseLibrary.map((t) => t.id));
      const fresh = incoming.filter((t) => !known.has(t.id));
      if (!fresh.length) return [];

      // Edits that arrived with the files only apply to tracks that are new;
      // a local edit on a track already in the library stays authoritative.
      const nextEdits = { ...edits };
      for (const track of fresh) {
        const travelled = result.edits?.[track.id];
        if (travelled && Object.keys(travelled).length) nextEdits[track.id] = travelled;
      }

      const nextBase = [...baseLibrary, ...fresh];
      const nextQueue = [...queue, ...fresh.map((t) => t.id)];
      set({ baseLibrary: nextBase, edits: nextEdits, library: merged(nextBase, nextEdits), queue: nextQueue });
      reshuffle(nextQueue, get().currentId);
      return fresh;
    },

    openEditor(id, tab = 'details') {
      set({ editingId: id, editorTab: tab });
    },

    setWriteSidecars(on) {
      set({ writeSidecars: on });
    },

    applyEdits(id, edits) {
      const next = { ...get().edits };
      const current = { ...(next[id] ?? {}) };
      for (const [key, value] of Object.entries(edits)) {
        // undefined means "no override" — drop the key rather than storing it.
        if (value === undefined) delete (current as Record<string, unknown>)[key];
        else (current as Record<string, unknown>)[key] = value;
      }
      if (Object.keys(current).length) next[id] = current;
      else delete next[id];
      const base = get().baseLibrary;
      set({ edits: next, library: merged(base, next) });
      void persistSidecar(id, next[id] ?? {});
    },

    revertEdits(id) {
      const next = { ...get().edits };
      delete next[id];
      set({ edits: next, library: merged(get().baseLibrary, next) });
      // Reverting removes the travelling copy too, so the file stops carrying
      // overrides it no longer has.
      void persistSidecar(id, {});
    },

    addTracks(tracks) {
      if (!tracks.length) return;
      const { baseLibrary, queue, edits } = get();
      const known = new Set(baseLibrary.map((t) => t.id));
      const fresh = tracks.filter((t) => !known.has(t.id));
      if (!fresh.length) return;
      const nextBase = [...baseLibrary, ...fresh];
      const nextQueue = [...queue, ...fresh.map((t) => t.id)];
      set({ baseLibrary: nextBase, library: merged(nextBase, edits), queue: nextQueue });
      reshuffle(nextQueue, get().currentId);
    },

    removeTrack(id) {
      const { baseLibrary, queue, currentId, edits } = get();
      const removedAt = queue.indexOf(id);
      const nextQueue = queue.filter((q) => q !== id);
      const wasCurrent = currentId === id;

      const nextBase = baseLibrary.filter((t) => t.id !== id);
      const nextEdits = { ...edits };
      delete nextEdits[id];
      set({
        baseLibrary: nextBase,
        edits: nextEdits,
        library: merged(nextBase, nextEdits),
        queue: nextQueue,
        editingId: get().editingId === id ? null : get().editingId,
      });

      // Purge every other reference, or previous/shuffle can resurrect it.
      for (let i = history.length - 1; i >= 0; i--) if (history[i] === id) history.splice(i, 1);
      shuffleBag = shuffleBag.filter((q) => q !== id);

      if (wasCurrent) {
        const wasPlaying = get().playing;
        const replacement = removedAt >= 0 ? nextQueue[Math.min(removedAt, nextQueue.length - 1)] : nextQueue[0];
        if (replacement) {
          void load(replacement, wasPlaying);
        } else {
          // Nothing left: fully detach the element so the removed file can't
          // keep playing from an already-buffered response.
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
          set({ currentId: null, playing: false, position: 0, duration: 0, error: null });
        }
      }
      reshuffle(nextQueue, get().currentId);
    },

    clearLibrary() {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      history.length = 0;
      shuffleBag = [];
      set({
        baseLibrary: [],
        edits: {},
        library: [],
        editingId: null,
        queue: [],
        currentId: null,
        playing: false,
        position: 0,
        duration: 0,
        error: null,
      });
    },

    playTrack(id, contextIds) {
      const current = get().currentId;
      if (current && current !== id) history.push(current);
      if (contextIds && contextIds.length) {
        set({ queue: contextIds });
        reshuffle(contextIds, id);
      }
      void load(id, true);
    },

    play() {
      const { currentId, queue } = get();
      const id = currentId ?? queue[0];
      if (!id) return;
      if (!audio.src || currentId !== id) {
        void load(id, true);
        return;
      }
      void engine.resume().then(() =>
        audio
          .play()
          .then(() => set({ playing: true }))
          .catch((err: Error) => set({ playing: false, error: err.message })),
      );
    },

    pause() {
      audio.pause();
      set({ playing: false });
    },

    toggle() {
      if (get().playing) get().pause();
      else get().play();
    },

    next(auto = false) {
      const { queue, currentId, repeat, shuffle } = get();
      if (!queue.length) return;

      if (auto && repeat === 'one' && currentId) {
        audio.currentTime = 0;
        void audio.play().catch(() => undefined);
        return;
      }

      if (currentId) history.push(currentId);

      let nextId: string | null = null;
      if (shuffle) {
        if (!shuffleBag.length) reshuffle(queue, currentId);
        nextId = shuffleBag.pop() ?? null;
        if (nextId === currentId) nextId = shuffleBag.pop() ?? nextId;
      } else {
        const i = currentId ? queue.indexOf(currentId) : -1;
        const j = i + 1;
        if (j < queue.length) nextId = queue[j];
        else if (repeat === 'all' || !auto) nextId = queue[0];
      }

      if (!nextId) {
        // End of queue with repeat off: stop cleanly at the last track.
        audio.pause();
        set({ playing: false, position: get().duration });
        return;
      }
      void load(nextId, true);
    },

    previous() {
      const { queue, currentId } = get();
      if (!queue.length) return;
      // Restart the track first, like every other player.
      if (audio.currentTime > 3) {
        audio.currentTime = 0;
        set({ position: 0 });
        return;
      }
      const prev = history.pop();
      if (prev) {
        void load(prev, true);
        return;
      }
      const i = currentId ? queue.indexOf(currentId) : 0;
      const j = i <= 0 ? queue.length - 1 : i - 1;
      void load(queue[j], true);
    },

    seek(seconds) {
      const d = get().duration || audio.duration || 0;
      const t = Math.max(0, Math.min(d || seconds, seconds));
      if (Number.isFinite(t)) {
        audio.currentTime = t;
        set({ position: t });
      }
    },

    seekBy(delta) {
      get().seek((audio.currentTime || 0) + delta);
    },

    setVolume(v) {
      const vol = Math.max(0, Math.min(1, v));
      engine.setVolume(vol);
      audio.muted = false;
      set({ volume: vol, muted: false });
    },

    toggleMute() {
      const muted = !get().muted;
      audio.muted = muted;
      set({ muted });
    },

    toggleShuffle() {
      const shuffle = !get().shuffle;
      set({ shuffle });
      if (shuffle) reshuffle(get().queue, get().currentId);
    },

    cycleRepeat() {
      const order: RepeatMode[] = ['off', 'all', 'one'];
      const i = order.indexOf(get().repeat);
      set({ repeat: order[(i + 1) % order.length] });
    },

    setVisualizer(id) {
      set({ visualizerId: getVisualizer(id).id });
    },
    toggleColorMode() {
      set({ colorMode: !get().colorMode });
    },
    setLyricsCoverLayout(on) {
      set({ lyricsCoverLayout: on });
    },
    setDotScene(id) {
      set({ dotScene: id });
    },
    toggleDotColor() {
      set({ dotColor: !get().dotColor });
    },
    setDotImage(url) {
      set({ dotImage: url });
    },
    setSidebar(visible) {
      set({ sidebarVisible: visible });
    },
    setImmersive(on) {
      set({ immersive: on });
    },
    setFullscreen(on) {
      set({ fullscreen: on });
    },
    setView(view) {
      set({ view });
    },
    setSearch(search) {
      set({ search });
    },
    setSort(sort) {
      set({ sort });
    },
    setScan(scan) {
      set({ scan });
    },

    enqueue(ids, playNext = false) {
      const { queue, currentId } = get();
      const filtered = ids.filter((id) => !queue.includes(id));
      if (!filtered.length) return;
      if (playNext && currentId) {
        const i = queue.indexOf(currentId);
        const next = [...queue.slice(0, i + 1), ...filtered, ...queue.slice(i + 1)];
        set({ queue: next });
      } else {
        set({ queue: [...queue, ...filtered] });
      }
    },

    removeFromQueue(id) {
      set({ queue: get().queue.filter((q) => q !== id) });
    },

    clearQueue() {
      const { currentId } = get();
      set({ queue: currentId ? [currentId] : [] });
    },

    hydrate(state) {
      if (!state) {
        set({ hydrated: true });
        engine.setVolume(get().volume);
        return;
      }
      const base = Array.isArray(state.library) ? state.library : [];
      const storedEdits = state.edits && typeof state.edits === 'object' ? state.edits : {};
      // Drop overrides whose track no longer exists.
      const edits: Record<string, TrackEdits> = {};
      for (const t of base) if (storedEdits[t.id]) edits[t.id] = storedEdits[t.id];
      const library = base.map((t) => mergeTrack(t, edits[t.id]));
      const ids = new Set(library.map((t) => t.id));
      const queue = (state.queue ?? []).filter((id) => ids.has(id));
      const currentId = state.currentTrackId && ids.has(state.currentTrackId) ? state.currentTrackId : null;
      const volume = typeof state.volume === 'number' ? state.volume : 0.85;

      set({
        baseLibrary: base,
        edits,
        library,
        queue: queue.length ? queue : library.map((t) => t.id),
        currentId,
        volume,
        muted: Boolean(state.muted),
        shuffle: Boolean(state.shuffle),
        repeat: state.repeat ?? 'off',
        // Mirage took over VU's slot, so anyone who left it there lands on it.
        visualizerId: getVisualizer(
          state.visualizerId === 'vu' ? 'dots' : (state.visualizerId ?? DEFAULT_VISUALIZER),
        ).id,
        colorMode: Boolean(state.colorMode),
        lyricsCoverLayout: state.lyricsCoverLayout !== false,
        dotScene: typeof state.dotScene === 'string' ? state.dotScene : DEFAULT_DOT_SCENE,
        dotColor: state.dotColor !== false,
        dotImage: typeof state.dotImage === 'string' ? state.dotImage : null,
        writeSidecars: state.writeSidecars !== false,
        sidebarVisible: state.sidebarVisible ?? true,
        watchedFolders: state.watchedFolders ?? [],
        hydrated: true,
      });

      engine.setVolume(volume);
      audio.muted = Boolean(state.muted);
      reshuffle(get().queue, currentId);

      // Restore the last track paused at its last position — never autoplay on launch.
      const track = library.find((t) => t.id === currentId);
      if (track) {
        audio.src = track.url;
        const restore = Math.max(0, Math.min(state.positionSec ?? 0, (track.duration || 0) - 1));
        const apply = () => {
          try {
            audio.currentTime = restore;
          } catch {
            /* metadata not ready yet */
          }
          set({ position: restore, duration: track.duration || audio.duration || 0 });
        };
        audio.addEventListener('loadedmetadata', apply, { once: true });
        set({ position: restore, duration: track.duration || 0 });
      }
    },

    setError(error) {
      set({ error });
    },

    _tick() {
      const d = Number.isFinite(audio.duration) ? audio.duration : get().duration;
      set({ position: audio.currentTime || 0, duration: d || 0 });
    },

    _onEnded() {
      get().next(true);
    },
  };
});

/* ---- element wiring: one place, outside React ---- */

audio.addEventListener('timeupdate', () => usePlayer.getState()._tick());
audio.addEventListener('durationchange', () => usePlayer.getState()._tick());
audio.addEventListener('ended', () => usePlayer.getState()._onEnded());
audio.addEventListener('play', () => {
  // A queued 'play' can land after the track was removed and the element
  // detached; without a current track there is nothing to be playing.
  if (usePlayer.getState().currentId) usePlayer.setState({ playing: true });
});
audio.addEventListener('pause', () => usePlayer.setState({ playing: false }));
audio.addEventListener('error', () => {
  // Clearing the library detaches the source, which fires a spurious error.
  if (!audio.getAttribute('src')) return;
  const { currentId, library } = usePlayer.getState();
  const track = library.find((t) => t.id === currentId);
  usePlayer.setState({
    playing: false,
    error: track ? `Could not play “${track.title}” — the file may be missing or unsupported.` : 'Playback error',
  });
});

export function currentTrack(state: PlayerState): Track | null {
  return state.library.find((t) => t.id === state.currentId) ?? null;
}

export { audio };
