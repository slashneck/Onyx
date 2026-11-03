import type { PersistedState } from '@shared/types';
import { usePlayer } from './player';

const SAVE_DEBOUNCE_MS = 900;
/**
 * Playback fires `timeupdate` several times a second, which would re-arm the
 * debounce forever and mean nothing is ever written while music is playing.
 * This is the longest we let that go before forcing a write.
 */
const SAVE_MAX_WAIT_MS = 5000;

function snapshot(): PersistedState {
  const s = usePlayer.getState();
  return {
    version: 1,
    // The scanned tracks, not the merged view — overrides ride alongside.
    library: s.baseLibrary,
    edits: s.edits,
    writeSidecars: s.writeSidecars,
    queue: s.queue,
    currentTrackId: s.currentId,
    positionSec: s.position,
    volume: s.volume,
    muted: s.muted,
    shuffle: s.shuffle,
    repeat: s.repeat,
    visualizerId: s.visualizerId,
    colorMode: s.colorMode,
    lyricsCoverLayout: s.lyricsCoverLayout,
    dotScene: s.dotScene,
    dotColor: s.dotColor,
    dotImage: s.dotImage,
    sidebarVisible: s.sidebarVisible,
    watchedFolders: s.watchedFolders,
  };
}

/** Persists library + last state, debounced, and flushes on exit. */
export function startPersistence(): () => void {
  let timer: number | undefined;
  let lastSaveAt = Date.now();

  const write = () => {
    window.clearTimeout(timer);
    timer = undefined;
    lastSaveAt = Date.now();
    void window.onyx.saveState(snapshot());
  };

  const schedule = () => {
    if (!usePlayer.getState().hydrated) return;
    if (Date.now() - lastSaveAt >= SAVE_MAX_WAIT_MS) {
      write();
      return;
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(write, SAVE_DEBOUNCE_MS);
  };

  const unsub = usePlayer.subscribe(schedule);

  // Backstop for long idle stretches where no state change arrives at all.
  const interval = window.setInterval(schedule, SAVE_MAX_WAIT_MS);

  const flush = () => {
    if (usePlayer.getState().hydrated) write();
  };
  window.addEventListener('beforeunload', flush);

  return () => {
    unsub();
    window.clearTimeout(timer);
    window.clearInterval(interval);
    window.removeEventListener('beforeunload', flush);
  };
}
