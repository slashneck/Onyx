import { protocol } from 'electron';
import { createReadStream, promises as fs } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import { serveCover } from './covers';

export const AUDIO_SCHEME = 'onyx-media';

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
};

/** Must run before app.whenReady(). */
export function registerAudioSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: AUDIO_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true },
    },
  ]);
}

/**
 * file path -> onyx-media:// url the renderer can feed to <audio>.
 *
 * The path is base64url-encoded rather than embedded as a URL path: as a
 * standard scheme, Chromium normalizes `scheme:///C:/x` into host `c`, which
 * silently destroys the drive letter. An opaque token survives normalization.
 */
export function toMediaUrl(filePath: string): string {
  const token = Buffer.from(path.resolve(filePath), 'utf8').toString('base64url');
  return `${AUDIO_SCHEME}://local/${token}`;
}

function fromMediaUrl(url: string): string {
  const token = new URL(url).pathname.replace(/^\//, '');
  if (!token) throw new Error('empty media token');
  const decoded = Buffer.from(token, 'base64url').toString('utf8');
  if (!decoded || !path.isAbsolute(decoded)) throw new Error('invalid media token');
  return decoded;
}

/**
 * Serves local audio with byte-range support so <audio> can seek inside
 * large FLAC/WAV files instead of buffering the whole thing.
 */
export function registerAudioProtocol(): void {
  protocol.handle(AUDIO_SCHEME, async (request) => {
    if (new URL(request.url).hostname === 'cover') return serveCover(request);

    let filePath: string;
    try {
      filePath = fromMediaUrl(request.url);
    } catch {
      return new Response('bad path', { status: 400 });
    }

    let size: number;
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) return new Response('not a file', { status: 404 });
      size = stat.size;
    } catch {
      if (process.env.ONYX_AUTOMATION) console.log('[protocol] miss', request.url, '->', filePath);
      return new Response('not found', { status: 404 });
    }

    const type = MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    const range = request.headers.get('range');
    const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;

    if (match) {
      const startRaw = match[1];
      const endRaw = match[2];
      let start: number;
      let end: number;
      if (startRaw === '') {
        // suffix range: last N bytes
        const suffix = Number(endRaw || 0);
        start = Math.max(0, size - suffix);
        end = size - 1;
      } else {
        start = Number(startRaw);
        end = endRaw === '' ? size - 1 : Math.min(Number(endRaw), size - 1);
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      }
      const stream = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream;
      return new Response(stream, {
        status: 206,
        headers: {
          'Content-Type': type,
          'Content-Length': String(end - start + 1),
          'Content-Range': `bytes ${start}-${end}/${size}`,
          'Accept-Ranges': 'bytes',
          // Never cache: a file can be deleted or replaced behind our back, and
          // a cached response would keep a removed track playable.
          'Cache-Control': 'no-store',
        },
      });
    }

    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': type,
        'Content-Length': String(size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      },
    });
  });
}
