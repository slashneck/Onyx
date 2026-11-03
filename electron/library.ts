import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import * as mm from 'music-metadata';
import { AUDIO_EXTENSIONS, looksLikeLrc, parseLrc, type ImportResult, type Track, type TrackEdits } from '../shared/types';
import { isPackPath, SIDECAR_SUFFIX } from '../shared/portable';
import { ingestCover } from './covers';
import { importPack, readSidecar } from './portable';
import { toMediaUrl } from './protocol';

const EXT_SET = new Set<string>(AUDIO_EXTENSIONS.map((e) => `.${e}`));
const MAX_LRC_BYTES = 2 * 1024 * 1024;

export function isAudioFile(file: string): boolean {
  return EXT_SET.has(path.extname(file).toLowerCase());
}

export function trackId(filePath: string): string {
  return createHash('sha1').update(path.resolve(filePath).toLowerCase()).digest('hex').slice(0, 16);
}

function titleFromPath(filePath: string): string {
  return path.basename(filePath, path.extname(filePath)).replace(/^\d+[\s._-]+/, '').trim() || path.basename(filePath);
}

/** Recursively collect audio files under a directory. */
export async function walkAudioFiles(dir: string, out: string[] = [], depth = 0): Promise<string[]> {
  if (depth > 12) return out;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      await walkAudioFiles(full, out, depth + 1);
    } else if (entry.isFile() && isAudioFile(full)) {
      out.push(full);
    }
  }
  return out;
}

export async function readTrack(filePath: string): Promise<Track> {
  const id = trackId(filePath);
  const base: Track = {
    id,
    path: filePath,
    url: toMediaUrl(filePath),
    title: titleFromPath(filePath),
    artist: 'Unknown Artist',
    album: 'Unknown Album',
    duration: 0,
    trackNo: null,
    year: null,
    albumArtist: '',
    genre: '',
    lyrics: '',
    syncedLyrics: [],
    format: path.extname(filePath).slice(1).toLowerCase(),
    sampleRate: null,
    bitrate: null,
    artwork: null,
    addedAt: Date.now(),
  };

  try {
    const meta = await mm.parseFile(filePath, { duration: true, skipPostHeaders: true });
    const { common, format } = meta;
    if (common.title?.trim()) base.title = common.title.trim();
    if (common.artist?.trim()) base.artist = common.artist.trim();
    else if (common.albumartist?.trim()) base.artist = common.albumartist.trim();
    if (common.album?.trim()) base.album = common.album.trim();
    base.trackNo = common.track?.no ?? null;
    base.year = common.year ?? null;
    if (common.albumartist?.trim()) base.albumArtist = common.albumartist.trim();
    if (common.genre?.length) base.genre = common.genre.filter(Boolean).join(', ');
    const lyrics = common.lyrics?.[0];
    if (typeof lyrics === 'string') base.lyrics = lyrics;
    else if (lyrics && typeof lyrics === 'object' && 'text' in lyrics) {
      base.lyrics = String((lyrics as { text?: unknown }).text ?? '');
    }
    // Some files ship LRC in the lyrics frame — keep the timings if so.
    if (base.lyrics && looksLikeLrc(base.lyrics)) {
      base.syncedLyrics = parseLrc(base.lyrics);
    }
    base.duration = format.duration ?? 0;
    base.sampleRate = format.sampleRate ?? null;
    base.bitrate = format.bitrate ? Math.round(format.bitrate / 1000) : null;
    if (format.container) base.format = format.container.replace(/\s+/g, '');

    const pic = common.picture?.[0];
    if (pic?.data) base.artwork = await ingestCover(pic.data);
  } catch {
    // Unreadable tags are fine — the filename-derived defaults stand.
  }

  // A `song.lrc` beside the audio beats untimed tags, and is the usual way
  // people keep lyrics they got from somewhere else.
  if (!base.syncedLyrics.length) {
    const lrc = await readLrcBeside(filePath);
    if (lrc) {
      base.lyrics = lrc;
      base.syncedLyrics = parseLrc(lrc);
    }
  }

  return base;
}

async function readLrcBeside(filePath: string): Promise<string | null> {
  const file = path.join(path.dirname(filePath), `${path.basename(filePath, path.extname(filePath))}.lrc`);
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > MAX_LRC_BYTES) return null;
    const text = await fs.readFile(file, 'utf8');
    return looksLikeLrc(text) ? text : null;
  } catch {
    return null;
  }
}

export interface ScanOptions {
  onProgress?: (scanned: number, total: number) => void;
  concurrency?: number;
}

export async function readTracks(files: string[], opts: ScanOptions = {}): Promise<ImportResult> {
  const concurrency = opts.concurrency ?? 8;
  const results: Track[] = new Array(files.length);
  const edits: Record<string, TrackEdits> = {};
  let next = 0;
  let done = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= files.length) return;
      const track = await readTrack(files[i]);
      results[i] = track;
      // Edits that shipped alongside the file take effect on import.
      const sidecar = await readSidecar(files[i]);
      if (sidecar) edits[track.id] = sidecar;
      done++;
      opts.onProgress?.(done, files.length);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
  return { tracks: results.filter(Boolean), edits };
}

/**
 * Expand a mixed list of files/folders into tracks. `.onyxpack` bundles are
 * unpacked first, so dropping one behaves exactly like dropping the song it
 * contains — cover, lyrics and tags included.
 */
export async function importPaths(paths: string[], opts: ScanOptions = {}): Promise<ImportResult> {
  const files: string[] = [];
  const packEdits: Record<string, TrackEdits> = {};

  for (const p of paths) {
    try {
      const stat = await fs.stat(p);
      if (stat.isDirectory()) {
        await walkAudioFiles(p, files);
      } else if (isPackPath(p)) {
        const unpacked = await importPack(p);
        if (unpacked) {
          files.push(unpacked.audioPath);
          packEdits[trackId(unpacked.audioPath)] = unpacked.edits;
        }
      } else if (isAudioFile(p)) {
        files.push(p);
      }
    } catch {
      // Skip anything that vanished between selection and scan.
    }
  }

  const unique = Array.from(new Set(files.map((f) => path.resolve(f))));
  unique.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const scanned = await readTracks(unique, opts);
  // A pack's own manifest wins over a sidecar we just wrote from it.
  return { tracks: scanned.tracks, edits: { ...scanned.edits, ...packEdits } };
}

/** Sidecars sit beside the audio; never mistake one for a track. */
export function isSidecarPath(file: string): boolean {
  return file.toLowerCase().endsWith(SIDECAR_SUFFIX);
}
