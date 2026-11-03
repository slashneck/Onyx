// Portable metadata: how ONYX edits travel with a song instead of living only
// in one machine's app state.
//
// Two carriers, same payload:
//   * a sidecar `<file>.onyx.json` written next to the audio file, so edits
//     survive a reinstall, a library rebuild, or moving the folder;
//   * an `.onyxpack` bundle (audio + manifest in one zip) for handing a song
//     to someone else so it opens with the cover, lyrics and tags intact.
//
// Everything read back through here is untrusted — a pack can come from anyone —
// so the parser validates and clamps rather than trusting the JSON.

import type { LyricLine, TrackEdits } from './types';

export const SIDECAR_VERSION = 1;
export const SIDECAR_SUFFIX = '.onyx.json';
export const PACK_EXTENSION = 'onyxpack';
export const PACK_MANIFEST = 'onyx.json';

/** Caps, applied on read so a malformed or hostile file can't blow up the UI. */
const MAX_TEXT = 2000;
const MAX_LYRIC_TEXT = 500;
const MAX_LYRIC_LINES = 5000;
const MAX_ARTWORK_CHARS = 6 * 1024 * 1024;

/** Raster formats only — an SVG cover would be an unnecessary script vector. */
const ARTWORK_MIME = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export interface SidecarAudioInfo {
  name: string;
  size?: number;
  durationSec?: number;
}

export interface OnyxSidecar {
  /** Schema version of this envelope. */
  onyx: number;
  /** App version that wrote it, for diagnostics only. */
  app?: string;
  updatedAt: number;
  audio?: SidecarAudioInfo;
  edits: TrackEdits;
}

export function sidecarPathFor(audioPath: string): string {
  return audioPath + SIDECAR_SUFFIX;
}

export function isPackPath(file: string): boolean {
  return file.toLowerCase().endsWith('.' + PACK_EXTENSION);
}

function cleanString(value: unknown, max = MAX_TEXT): string | undefined {
  if (typeof value !== 'string') return undefined;
  // Strip control characters; they have no business in a tag and break layout.
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return text.length > max ? text.slice(0, max) : text;
}

/** Same as cleanString, for multi-line text: line breaks are the content here. */
function cleanMultiline(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max) : text;
}

function cleanInt(value: unknown, min: number, max: number): number | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const n = Math.round(value);
  if (n < min || n > max) return undefined;
  return n;
}

function cleanArtwork(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  if (value.length > MAX_ARTWORK_CHARS) return undefined;
  return ARTWORK_MIME.test(value) ? value : undefined;
}

function cleanLyrics(value: unknown): LyricLine[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: LyricLine[] = [];
  for (const raw of value.slice(0, MAX_LYRIC_LINES)) {
    if (!raw || typeof raw !== 'object') continue;
    const line = raw as { time?: unknown; text?: unknown };
    const time = typeof line.time === 'number' && Number.isFinite(line.time) ? line.time : NaN;
    const text = cleanString(line.text, MAX_LYRIC_TEXT);
    if (Number.isNaN(time) || time < 0 || time > 86400 || text === undefined) continue;
    out.push({ time: Number(time.toFixed(3)), text });
  }
  return out.sort((a, b) => a.time - b.time);
}

/**
 * Validates a parsed sidecar/manifest and returns only the fields that survive.
 * Returns null when the envelope isn't recognisably ours.
 */
export function parseSidecar(raw: unknown): OnyxSidecar | null {
  if (!raw || typeof raw !== 'object') return null;
  const envelope = raw as Record<string, unknown>;
  const version = envelope.onyx;
  if (typeof version !== 'number' || version < 1 || version > SIDECAR_VERSION) return null;

  const source = (envelope.edits && typeof envelope.edits === 'object' ? envelope.edits : {}) as Record<string, unknown>;
  const edits: TrackEdits = {};

  const title = cleanString(source.title);
  if (title !== undefined) edits.title = title;
  const artist = cleanString(source.artist);
  if (artist !== undefined) edits.artist = artist;
  const album = cleanString(source.album);
  if (album !== undefined) edits.album = album;
  const albumArtist = cleanString(source.albumArtist);
  if (albumArtist !== undefined) edits.albumArtist = albumArtist;
  const genre = cleanString(source.genre);
  if (genre !== undefined) edits.genre = genre;
  const lyrics = cleanMultiline(source.lyrics, MAX_LYRIC_LINES * 16);
  if (lyrics !== undefined) edits.lyrics = lyrics;

  const trackNo = cleanInt(source.trackNo, 0, 10000);
  if (trackNo !== undefined) edits.trackNo = trackNo;
  const year = cleanInt(source.year, 0, 9999);
  if (year !== undefined) edits.year = year;

  const artwork = cleanArtwork(source.artwork);
  if (artwork !== undefined) edits.artwork = artwork;
  const synced = cleanLyrics(source.syncedLyrics);
  if (synced !== undefined) edits.syncedLyrics = synced;

  const audioRaw = envelope.audio as Record<string, unknown> | undefined;
  const audio: SidecarAudioInfo | undefined =
    audioRaw && typeof audioRaw === 'object'
      ? {
          name: cleanString(audioRaw.name, 512) ?? '',
          size: typeof audioRaw.size === 'number' ? audioRaw.size : undefined,
          durationSec: typeof audioRaw.durationSec === 'number' ? audioRaw.durationSec : undefined,
        }
      : undefined;

  return {
    onyx: SIDECAR_VERSION,
    app: cleanString(envelope.app, 32),
    updatedAt: typeof envelope.updatedAt === 'number' ? envelope.updatedAt : Date.now(),
    audio,
    edits,
  };
}

export function buildSidecar(edits: TrackEdits, audio: SidecarAudioInfo, appVersion: string): OnyxSidecar {
  return {
    onyx: SIDECAR_VERSION,
    app: appVersion,
    updatedAt: Date.now(),
    audio,
    edits,
  };
}

/** True when there's nothing worth writing to disk. */
export function isEmptyEdits(edits: TrackEdits | undefined): boolean {
  if (!edits) return true;
  return Object.values(edits).every((v) => v === undefined);
}
