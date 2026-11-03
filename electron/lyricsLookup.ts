import { app, net } from 'electron';
import type { LyricMatch, LyricSearchResult } from '../shared/types';

const SEARCH_URL = 'https://lrclib.net/api/search';
const TIMEOUT_MS = 12000;
const MAX_RESPONSE_CHARS = 8 * 1024 * 1024;
const MAX_MATCHES = 12;

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

/** The response is untrusted: anything off-shape is dropped, not passed along. */
function toMatches(body: unknown): LyricMatch[] {
  if (!Array.isArray(body)) return [];
  const out: LyricMatch[] = [];
  for (const raw of body.slice(0, MAX_MATCHES)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    out.push({
      id: typeof r.id === 'number' ? r.id : out.length,
      title: text(r.trackName ?? r.name, 300),
      artist: text(r.artistName, 300),
      album: text(r.albumName, 300),
      duration: typeof r.duration === 'number' && Number.isFinite(r.duration) ? r.duration : 0,
      instrumental: r.instrumental === true,
      plainLyrics: text(r.plainLyrics, 200000),
      syncedLyrics: text(r.syncedLyrics, 300000),
    });
  }
  return out;
}

async function search(params: Record<string, string>): Promise<LyricMatch[]> {
  const url = new URL(SEARCH_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const res = await net.fetch(url.href, {
    headers: { 'User-Agent': `ONYX/${app.getVersion()} (https://github.com/slashneck/Onyx)` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`the lyrics service answered ${res.status}`);
  const raw = await res.text();
  if (raw.length > MAX_RESPONSE_CHARS) throw new Error('the lyrics service sent too much data');
  return toMatches(JSON.parse(raw));
}

/**
 * Looks a song up on LRCLIB. This is ONYX's only network call apart from the
 * update check, and it only ever runs when the user presses the search button.
 */
export async function findLyrics(title: string, artist: string): Promise<LyricSearchResult> {
  const cleanTitle = title.trim().slice(0, 200);
  const cleanArtist = artist.trim().slice(0, 200);
  if (!cleanTitle) return { ok: false, matches: [], reason: 'Enter a song title first.' };
  try {
    let matches = cleanArtist ? await search({ track_name: cleanTitle, artist_name: cleanArtist }) : [];
    if (!matches.length) matches = await search({ q: `${cleanTitle} ${cleanArtist}`.trim() });
    return { ok: true, matches };
  } catch (err) {
    return { ok: false, matches: [], reason: err instanceof Error ? err.message : 'The search failed.' };
  }
}
