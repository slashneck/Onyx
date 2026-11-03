import { app } from 'electron';
import AdmZip from 'adm-zip';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  buildSidecar,
  isEmptyEdits,
  PACK_MANIFEST,
  parseSidecar,
  sidecarPathFor,
  type OnyxSidecar,
} from '../shared/portable';
import type { TrackEdits } from '../shared/types';
import { coverToDataUrl, ingestDataUrl } from './covers';

const MAX_SIDECAR_BYTES = 12 * 1024 * 1024;
/** Refuse to unpack anything absurd — a pack is one song, not an archive. */
const MAX_PACK_AUDIO_BYTES = 512 * 1024 * 1024;

function appVersion(): string {
  try {
    return app.getVersion();
  } catch {
    return 'dev';
  }
}

/** A cache url means nothing on another machine, so files carry the image itself. */
async function withInlineArtwork(edits: TrackEdits): Promise<TrackEdits> {
  if (typeof edits.artwork !== 'string' || edits.artwork.startsWith('data:')) return edits;
  const inline = await coverToDataUrl(edits.artwork);
  const copy = { ...edits };
  if (inline) copy.artwork = inline;
  else delete copy.artwork;
  return copy;
}

/** The reverse, for edits arriving from a file. */
async function withCachedArtwork(edits: TrackEdits): Promise<TrackEdits> {
  if (typeof edits.artwork !== 'string') return edits;
  const url = await ingestDataUrl(edits.artwork);
  const copy = { ...edits };
  if (url) copy.artwork = url;
  else delete copy.artwork;
  return copy;
}

/** Reads `<file>.onyx.json`, returning validated edits or null. */
export async function readSidecar(audioPath: string): Promise<TrackEdits | null> {
  const file = sidecarPathFor(audioPath);
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > MAX_SIDECAR_BYTES) return null;
    const parsed = parseSidecar(JSON.parse(await fs.readFile(file, 'utf8')));
    if (!parsed || isEmptyEdits(parsed.edits)) return null;
    return await withCachedArtwork(parsed.edits);
  } catch {
    // No sidecar, unreadable, or not valid JSON — all equally "nothing to add".
    return null;
  }
}

/**
 * Writes (or removes) the sidecar beside an audio file. Best-effort: a read-only
 * music folder or a removable drive that vanished must not fail an edit, since
 * the edit is already safe in the app's own state.
 */
export async function writeSidecar(
  audioPath: string,
  edits: TrackEdits,
  durationSec?: number,
): Promise<{ ok: boolean; path: string; reason?: string }> {
  const file = sidecarPathFor(audioPath);
  try {
    if (isEmptyEdits(edits)) {
      await fs.rm(file, { force: true });
      return { ok: true, path: file };
    }
    let size: number | undefined;
    try {
      size = (await fs.stat(audioPath)).size;
    } catch {
      /* the audio file may be gone; the sidecar is still worth keeping */
    }
    const envelope = buildSidecar(
      await withInlineArtwork(edits),
      { name: path.basename(audioPath), size, durationSec },
      appVersion(),
    );
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(envelope, null, 2), 'utf8');
    await fs.rename(tmp, file);
    return { ok: true, path: file };
  } catch (err) {
    return { ok: false, path: file, reason: err instanceof Error ? err.message : 'write failed' };
  }
}

/** Bundles one song plus its metadata into a single shareable file. */
export async function exportPack(
  audioPath: string,
  edits: TrackEdits,
  destination: string,
  durationSec?: number,
): Promise<{ ok: boolean; path: string; reason?: string }> {
  try {
    const audio = await fs.readFile(audioPath);
    const envelope: OnyxSidecar = buildSidecar(
      await withInlineArtwork(edits),
      { name: path.basename(audioPath), size: audio.byteLength, durationSec },
      appVersion(),
    );

    const zip = new AdmZip();
    // Keep the original extension so the audio stays playable if someone just
    // unzips the pack by hand.
    zip.addFile(`audio${path.extname(audioPath).toLowerCase()}`, audio);
    zip.addFile(PACK_MANIFEST, Buffer.from(JSON.stringify(envelope, null, 2), 'utf8'));
    await fs.mkdir(path.dirname(destination), { recursive: true });
    zip.writeZip(destination);
    return { ok: true, path: destination };
  } catch (err) {
    return { ok: false, path: destination, reason: err instanceof Error ? err.message : 'export failed' };
  }
}

/** Where packs land when someone drops one in. */
export function importedDir(): string {
  return path.join(app.getPath('userData'), 'Imported');
}

async function uniquePath(dir: string, name: string): Promise<string> {
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  for (let i = 0; i < 500; i++) {
    const candidate = path.join(dir, i === 0 ? name : `${stem} (${i})${ext}`);
    try {
      await fs.access(candidate);
    } catch {
      return candidate;
    }
  }
  return path.join(dir, `${stem}-${Date.now()}${ext}`);
}

export interface UnpackResult {
  audioPath: string;
  edits: TrackEdits;
}

/**
 * Extracts a `.onyxpack` into the managed import folder and returns the audio
 * path plus its metadata. Entry names are taken as untrusted: only the two
 * entries we expect are read, by exact name, so nothing can traverse out.
 */
export async function importPack(packPath: string): Promise<UnpackResult | null> {
  try {
    const zip = new AdmZip(packPath);
    const entries = zip.getEntries();

    const manifestEntry = entries.find((e) => e.entryName === PACK_MANIFEST);
    const audioEntry = entries.find((e) => /^audio\.[a-z0-9]+$/i.test(e.entryName));
    if (!audioEntry) return null;

    const audioData = audioEntry.getData();
    if (!audioData?.length || audioData.length > MAX_PACK_AUDIO_BYTES) return null;

    let edits: TrackEdits = {};
    let preferredName = '';
    if (manifestEntry) {
      const parsed = parseSidecar(JSON.parse(manifestEntry.getData().toString('utf8')));
      if (parsed) {
        edits = parsed.edits;
        preferredName = parsed.audio?.name ?? '';
      }
    }

    const dir = importedDir();
    await fs.mkdir(dir, { recursive: true });

    // Trust only the basename of the recorded filename, and only its stem —
    // the extension comes from the entry we actually read.
    const ext = path.extname(audioEntry.entryName).toLowerCase();
    const safeStem = path.basename(preferredName || path.basename(packPath, path.extname(packPath)), path.extname(preferredName || '.x'))
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .slice(0, 120)
      .trim();
    const target = await uniquePath(dir, `${safeStem || 'track'}${ext}`);

    await fs.writeFile(target, audioData);
    // Leave a sidecar too, so the imported copy stays self-describing.
    if (!isEmptyEdits(edits)) await writeSidecar(target, edits);

    return { audioPath: target, edits: await withCachedArtwork(edits) };
  } catch {
    return null;
  }
}
