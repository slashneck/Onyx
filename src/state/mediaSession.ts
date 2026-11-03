import type { MediaCommand } from '@shared/types';
import { coverAtSize } from '../utils/artwork';
import { audio, currentTrack, usePlayer } from './player';

/**
 * Chromium's media session is what puts the track, artist and album art in the
 * Windows volume flyout / SMTC overlay, and what hardware media keys drive.
 * The main process also forwards global shortcuts as a fallback, so commands
 * arriving within a few frames of a session action are ignored as duplicates.
 */
const DEDUPE_MS = 350;
let lastActionAt = 0;

function markHandled(): void {
  lastActionAt = performance.now();
}

function runCommand(cmd: MediaCommand): void {
  const s = usePlayer.getState();
  switch (cmd) {
    case 'play':
      s.play();
      break;
    case 'pause':
      s.pause();
      break;
    case 'playpause':
      s.toggle();
      break;
    case 'next':
      s.next();
      break;
    case 'previous':
      s.previous();
      break;
    case 'stop':
      s.pause();
      s.seek(0);
      break;
  }
}

/**
 * The volume flyout's art is fetched outside the page, where our private url
 * scheme doesn't resolve, so the session gets the image itself.
 */
async function attachArtwork(trackId: string, artwork: string | null): Promise<void> {
  const source = coverAtSize(artwork, 512);
  if (!source || !navigator.mediaSession) return;
  try {
    let src = source;
    let type = 'image/jpeg';
    if (!source.startsWith('data:')) {
      const blob = await (await fetch(source)).blob();
      type = blob.type || type;
      src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
    const metadata = navigator.mediaSession.metadata;
    // The track may have changed while this was loading.
    if (metadata && usePlayer.getState().currentId === trackId) {
      metadata.artwork = [{ src, sizes: '512x512', type }];
    }
  } catch {
    /* no art in the flyout is not worth interrupting anything for */
  }
}

export function startMediaSession(): () => void {
  const ms = navigator.mediaSession;

  if (ms) {
    const bind = (action: MediaSessionAction, handler: () => void) => {
      try {
        ms.setActionHandler(action, () => {
          markHandled();
          handler();
        });
      } catch {
        // Unsupported action on this build — ignore.
      }
    };

    bind('play', () => usePlayer.getState().play());
    bind('pause', () => usePlayer.getState().pause());
    bind('stop', () => runCommand('stop'));
    bind('nexttrack', () => usePlayer.getState().next());
    bind('previoustrack', () => usePlayer.getState().previous());

    try {
      ms.setActionHandler('seekto', (details) => {
        markHandled();
        if (typeof details.seekTime === 'number') usePlayer.getState().seek(details.seekTime);
      });
      ms.setActionHandler('seekforward', () => {
        markHandled();
        usePlayer.getState().seekBy(10);
      });
      ms.setActionHandler('seekbackward', () => {
        markHandled();
        usePlayer.getState().seekBy(-10);
      });
    } catch {
      /* older builds lack seek actions */
    }
  }

  let lastKey = '';
  const syncMetadata = () => {
    const state = usePlayer.getState();
    const track = currentTrack(state);
    if (!ms) return;

    const key = `${track?.id ?? ''}|${state.playing}|${track?.artwork ?? ''}|${track?.title ?? ''}`;
    if (key !== lastKey) {
      lastKey = key;
      if (track) {
        ms.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album,
          artwork: [],
        });
      } else {
        ms.metadata = null;
      }
      ms.playbackState = track ? (state.playing ? 'playing' : 'paused') : 'none';
      if (track) void attachArtwork(track.id, track.artwork);

      window.onyx.updateNowPlaying({
        title: track?.title ?? '',
        artist: track?.artist ?? '',
        album: track?.album ?? '',
        artwork: track?.artwork ?? null,
        playing: state.playing,
        duration: state.duration,
        position: state.position,
      });
    }

    // Position state drives the scrubber in the OS overlay.
    if (track && Number.isFinite(audio.duration) && audio.duration > 0) {
      try {
        ms.setPositionState({
          duration: audio.duration,
          playbackRate: audio.playbackRate || 1,
          position: Math.min(audio.currentTime || 0, audio.duration),
        });
      } catch {
        /* position updates are best-effort */
      }
    }
  };

  const unsub = usePlayer.subscribe(syncMetadata);
  const interval = window.setInterval(syncMetadata, 1000);
  syncMetadata();

  const offCommand = window.onyx.onMediaCommand((cmd) => {
    if (performance.now() - lastActionAt < DEDUPE_MS) return;
    runCommand(cmd);
  });

  return () => {
    unsub();
    window.clearInterval(interval);
    offCommand();
  };
}
