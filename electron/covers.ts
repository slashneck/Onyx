import { app, nativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

/**
 * Cover art lives in a content-addressed folder, not in the state file. Keeping
 * it as base64 in the state meant the whole lot was rewritten every few seconds
 * during playback, and it forced covers to be small.
 */
export const COVER_URL_PREFIX = 'onyx-media://cover/';

const COVER_NAME = /^[a-f0-9]{40}\.(jpg|png|webp|gif)$/;
const MAX_COVER_BYTES = 40 * 1024 * 1024;
const THUMB_SIZES = new Set([96, 512]);
/** Portable files cap artwork at 6 MB of text, so stay comfortably under it. */
const PORTABLE_MAX_CHARS = 5 * 1024 * 1024;

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

function coversDir(): string {
  return path.join(app.getPath('userData'), 'covers');
}

/** Trusts the bytes rather than a tag's claim about what they are. */
function sniffExtension(data: Uint8Array): string | null {
  if (data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg';
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return 'png';
  if (data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46) return 'gif';
  const riff = data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46;
  if (riff && data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50) return 'webp';
  return null;
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

async function writeAtomic(file: string, data: Uint8Array): Promise<void> {
  // Scans run concurrently and two tracks can share a cover, so each writer
  // needs its own temp name.
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

export async function ingestCover(data: Uint8Array): Promise<string | null> {
  if (!data.length || data.length > MAX_COVER_BYTES) return null;
  const ext = sniffExtension(data);
  if (!ext) return null;
  const name = `${createHash('sha1').update(data).digest('hex')}.${ext}`;
  const dir = coversDir();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  if (!(await exists(file))) await writeAtomic(file, data);
  return COVER_URL_PREFIX + name;
}

export async function ingestDataUrl(dataUrl: string): Promise<string | null> {
  const match = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) return null;
  return ingestCover(Buffer.from(match[1], 'base64'));
}

function nameFromUrl(url: string): string | null {
  if (!url.startsWith(COVER_URL_PREFIX)) return null;
  const name = url.slice(COVER_URL_PREFIX.length).split('?')[0];
  return COVER_NAME.test(name) ? name : null;
}

/**
 * Turns a cached cover back into a data url for files that leave this machine,
 * since a cache url means nothing anywhere else. Oversized art is re-encoded so
 * the receiver's size limit doesn't silently drop it.
 */
export async function coverToDataUrl(url: string): Promise<string | null> {
  const name = nameFromUrl(url);
  if (!name) return null;
  try {
    const data = await fs.readFile(path.join(coversDir(), name));
    const ext = name.slice(name.lastIndexOf('.') + 1);
    const inline = `data:${MIME[ext]};base64,${data.toString('base64')}`;
    if (inline.length <= PORTABLE_MAX_CHARS) return inline;
    const image = nativeImage.createFromBuffer(data);
    if (image.isEmpty()) return null;
    const size = image.getSize();
    const scaled = image.resize(size.width >= size.height ? { width: 1600 } : { height: 1600 });
    return `data:image/jpeg;base64,${scaled.toJPEG(88).toString('base64')}`;
  } catch {
    return null;
  }
}

/** Drops cached covers nothing refers to any more, along with their thumbnails. */
export async function collectUnusedCovers(keep: Set<string>): Promise<void> {
  let entries: string[];
  try {
    entries = await fs.readdir(coversDir());
  } catch {
    return;
  }
  const kept = new Set<string>();
  for (const url of keep) {
    const name = nameFromUrl(url);
    if (name) kept.add(name.slice(0, 40));
  }
  await Promise.all(
    entries
      .filter((entry) => !kept.has(entry.slice(0, 40)))
      .map((entry) => fs.rm(path.join(coversDir(), entry), { force: true }).catch(() => undefined)),
  );
}

function coverResponse(file: string, type: string, size: number): Response {
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': type,
      'Content-Length': String(size),
      // Mirage reads cover pixels, which needs the canvas to stay untainted.
      'Access-Control-Allow-Origin': '*',
      // Content-addressed: a name can never start meaning different bytes.
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}

/** Serves onyx-media://cover/<hash>.<ext>, optionally as a cached thumbnail. */
export async function serveCover(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const name = url.pathname.replace(/^\//, '');
  if (!COVER_NAME.test(name)) return new Response('bad cover', { status: 400 });

  const file = path.join(coversDir(), name);
  const type = MIME[name.slice(name.lastIndexOf('.') + 1)];
  try {
    const wanted = Number(url.searchParams.get('size'));
    if (THUMB_SIZES.has(wanted)) {
      const thumb = path.join(coversDir(), `${name.slice(0, 40)}.w${wanted}.jpeg`);
      if (!(await exists(thumb))) {
        const image = nativeImage.createFromBuffer(await fs.readFile(file));
        // Formats nativeImage can't decode fall through to the original.
        if (!image.isEmpty()) {
          const size = image.getSize();
          const scaled =
            Math.max(size.width, size.height) <= wanted
              ? image
              : image.resize(size.width >= size.height ? { width: wanted } : { height: wanted });
          await writeAtomic(thumb, scaled.toJPEG(84));
        }
      }
      if (await exists(thumb)) return coverResponse(thumb, 'image/jpeg', (await fs.stat(thumb)).size);
    }
    return coverResponse(file, type, (await fs.stat(file)).size);
  } catch {
    return new Response('not found', { status: 404 });
  }
}
