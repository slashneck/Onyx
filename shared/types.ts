// Types shared between the Electron main process and the renderer.

export const AUDIO_EXTENSIONS = ['mp3', 'flac', 'wav', 'm4a', 'ogg', 'opus', 'aac', 'oga'] as const;

/** One lyric line pinned to a moment in the track. */
export interface LyricLine {
  /** Seconds from the start of the track. */
  time: number;
  text: string;
}

const LRC_LINE = /^\s*((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/;
const LRC_STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

/**
 * Parses LRC-style text. A single timestamp can carry several stamps (repeated
 * choruses), and untimed lines are kept only when nothing is timed at all.
 */
export function parseLrc(text: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const match = LRC_LINE.exec(raw);
    if (!match) continue;
    const body = match[2].trim();
    LRC_STAMP.lastIndex = 0;
    let stamp: RegExpExecArray | null;
    while ((stamp = LRC_STAMP.exec(match[1])) !== null) {
      const minutes = Number(stamp[1]);
      const seconds = Number(stamp[2]);
      const fracRaw = stamp[3] ?? '0';
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      out.push({ time: minutes * 60 + seconds + frac, text: body });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

export function formatLrcTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.round((safe - Math.floor(safe)) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(Math.min(99, cs)).padStart(2, '0')}`;
}

export function toLrc(lines: LyricLine[]): string {
  return lines
    .slice()
    .sort((a, b) => a.time - b.time)
    .map((l) => `[${formatLrcTime(l.time)}]${l.text}`)
    .join('\n');
}

/** True when the text carries at least one timestamp. */
export function looksLikeLrc(text: string): boolean {
  return /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(text);
}

const LRC_META_LINE = /^\s*\[[a-z]+:.*\]\s*$/i;

/** The readable lines of a lyrics blob, with any LRC stamps and metadata removed. */
export function plainLyricLines(lyrics: string): string[] {
  const out: string[] = [];
  for (const raw of lyrics.split(/\r?\n/)) {
    if (LRC_META_LINE.test(raw)) continue;
    const text = raw.replace(LRC_STAMP, '').trim();
    if (text) out.push(text);
  }
  return out;
}

/**
 * Rebuilds the editable list from what a track stores: `lyrics` keeps every line
 * in order, `syncedLyrics` only the timed ones. Reading the timed list alone is
 * what used to make untimed lines vanish when the editor was reopened.
 */
export function draftLyricLines(lyrics: string, synced: LyricLine[]): LyricLine[] {
  const timed = synced.map((l) => ({ ...l }));
  if (!lyrics.trim()) return timed;
  if (looksLikeLrc(lyrics) && timed.length) return timed;

  const plain = plainLyricLines(lyrics);
  // Packs from 1.0.0 flattened `lyrics` onto one line; the timed list is better.
  if (timed.length > 1 && plain.length <= 1) return timed;

  const used = new Array<boolean>(timed.length).fill(false);
  const lines: LyricLine[] = plain.map((text) => {
    const hit = timed.findIndex((l, i) => !used[i] && l.text.trim() === text);
    if (hit < 0) return { time: -1, text };
    used[hit] = true;
    return { time: timed[hit].time, text };
  });

  // Timed entries with no plain counterpart, such as instrumental breaks.
  timed.forEach((line, i) => {
    if (used[i]) return;
    const at = lines.findIndex((l) => l.time > line.time);
    if (at < 0) lines.push(line);
    else lines.splice(at, 0, line);
  });
  return lines;
}

/** Index of the line active at `position`, or -1 before the first line. */
export function activeLyricIndex(lines: LyricLine[], position: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= position) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export interface Track {
  /** Stable id derived from the absolute path. */
  id: string;
  path: string;
  /** file:// url used by the <audio> element */
  url: string;
  title: string;
  artist: string;
  album: string;
  /** seconds; 0 when unknown until playback reports it */
  duration: number;
  trackNo: number | null;
  year: number | null;
  albumArtist: string;
  genre: string;
  /** Unsynchronised lyrics from the file's tags, if present. */
  lyrics: string;
  /** Lyrics with a timestamp per line, sorted by time. */
  syncedLyrics: LyricLine[];
  format: string;
  sampleRate: number | null;
  bitrate: number | null;
  /** Cover art: an onyx-media://cover/ url into the on-disk cache, if any. */
  artwork: string | null;
  addedAt: number;
}

/**
 * User overrides for a track's tags, stored in ONYX's own state.
 *
 * Editing never rewrites the audio file: each container (ID3, Vorbis comments,
 * MP4 atoms) needs its own writer, and a bad write corrupts the file. Overrides
 * are applied on top of whatever the file's real tags say, and can be reverted
 * per field or wholesale.
 */
export interface TrackEdits {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  trackNo?: number | null;
  year?: number | null;
  genre?: string;
  lyrics?: string;
  syncedLyrics?: LyricLine[];
  artwork?: string | null;
}

export const EDITABLE_FIELDS = [
  'title',
  'artist',
  'album',
  'albumArtist',
  'trackNo',
  'year',
  'genre',
  'lyrics',
  'syncedLyrics',
  'artwork',
] as const satisfies ReadonlyArray<keyof TrackEdits>;

/** Applies overrides over a scanned track. Identity/technical fields are fixed. */
export function mergeTrack(base: Track, edits: TrackEdits | undefined): Track {
  if (!edits) return base;
  const merged: Track = { ...base };
  for (const field of EDITABLE_FIELDS) {
    const value = edits[field];
    if (value !== undefined) {
      // Each field is assigned through its own key, so the cast is contained.
      (merged as unknown as Record<string, unknown>)[field] = value;
    }
  }
  return merged;
}

/**
 * What an import produced: the scanned tracks, plus any edits that travelled
 * with them (from a sidecar file or an .onyxpack bundle), keyed by track id.
 */
export interface ImportResult {
  tracks: Track[];
  edits: Record<string, TrackEdits>;
}

/** Where the background updater has got to. */
export interface UpdateStatus {
  state: 'idle' | 'checking' | 'downloading' | 'ready' | 'error' | 'unsupported';
  version?: string;
  percent?: number;
  message?: string;
}

/** Outcome of writing a sidecar or exporting a pack. */
export interface PortableResult {
  ok: boolean;
  path: string;
  reason?: string;
}

/** One candidate from an online lyrics search. */
export interface LyricMatch {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string;
  syncedLyrics: string;
}

export interface LyricSearchResult {
  ok: boolean;
  matches: LyricMatch[];
  reason?: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface PersistedState {
  version: number;
  library: Track[];
  queue: string[];
  currentTrackId: string | null;
  positionSec: number;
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
  /** Per-track tag overrides, keyed by track id. */
  edits: Record<string, TrackEdits>;
  /** Mirror edits into a sidecar file next to each audio file. */
  writeSidecars: boolean;
  sidebarVisible: boolean;
  watchedFolders: string[];
}

export interface ScanProgress {
  scanned: number;
  total: number;
  done: boolean;
}

export interface NowPlayingPayload {
  title: string;
  artist: string;
  album: string;
  artwork: string | null;
  playing: boolean;
  duration: number;
  position: number;
}

/** Commands the OS media layer can send back to the renderer. */
export type MediaCommand = 'play' | 'pause' | 'playpause' | 'next' | 'previous' | 'stop';

export interface OnyxApi {
  getVersion(): Promise<string>;
  pickFiles(): Promise<ImportResult>;
  pickFolder(): Promise<ImportResult>;
  importPaths(paths: string[]): Promise<ImportResult>;
  /** Writes `<file>.onyx.json` beside the audio so edits travel with it. */
  writeSidecar(payload: { path: string; edits: TrackEdits; duration?: number }): Promise<PortableResult>;
  /** Bundles a song plus its metadata into one shareable `.onyxpack`. */
  exportPack(payload: {
    path: string;
    edits: TrackEdits;
    suggestedName: string;
    duration?: number;
    /** Test-harness only: skips the save dialog. Ignored in normal runs. */
    destination?: string;
  }): Promise<PortableResult>;
  reveal(target: string): void;
  /** Current updater state, and a way to apply a downloaded update. */
  getUpdateStatus(): Promise<UpdateStatus>;
  checkForUpdate(): Promise<UpdateStatus>;
  installUpdate(): Promise<boolean>;
  onUpdateStatus(cb: (status: UpdateStatus) => void): () => void;
  /** Resolves a dropped File to its absolute path, or null if unavailable. */
  pathForFile(file: File): string | null;
  /** Opens an image picker and returns it as a data: url, or null if cancelled. */
  pickImage(): Promise<string | null>;
  /** Stores an image in the cover cache and returns its url. */
  storeCover(dataUrl: string): Promise<string | null>;
  /** Searches online for lyrics. Sends the title and artist, only when called. */
  findLyrics(query: { title: string; artist: string }): Promise<LyricSearchResult>;
  rescanFolders(folders: string[]): Promise<ImportResult>;
  loadState(): Promise<PersistedState | null>;
  saveState(state: PersistedState): Promise<void>;
  updateNowPlaying(payload: NowPlayingPayload): void;
  onMediaCommand(cb: (cmd: MediaCommand) => void): () => void;
  onScanProgress(cb: (p: ScanProgress) => void): () => void;
  onOpenPaths(cb: (paths: string[]) => void): () => void;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    setFullScreen(on: boolean): Promise<boolean>;
    isFullScreen(): Promise<boolean>;
    onFullScreenChange(cb: (on: boolean) => void): () => void;
  };
}

declare global {
  interface Window {
    onyx: OnyxApi;
  }
}
