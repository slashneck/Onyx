import { parseLrc, type LyricLine, type Track } from '@shared/types';

/**
 * A wholly fictional library used for marketing captures. None of this refers
 * to real artists, releases, or files on the machine â€” the audio behind every
 * entry is a single synthesized tone bed, and the cover art is drawn here.
 */
interface DemoSpec {
  title: string;
  artist: string;
  album: string;
  duration: number;
  trackNo: number;
  year: number;
  bitrate: number;
  format: string;
  genre: string;
}

/**
 * Invented lyrics for the headline demo track, timed against the synthesized
 * audio so the Lyrics visualizer has something real to follow.
 */
const DEMO_LRC = `[00:12.00]Signal in the ultraviolet
[00:16.40]counting down the quiet hours
[00:20.80]every window holds a satellite
[00:25.20]burning slow above the towers
[00:33.60]We were built for open water
[00:38.00]charts we drew and never followed
[00:42.40]hold the line a little longer
[00:46.80]let the dark stay dark and hollow
[00:55.20]Drift
[00:57.60]drift
[01:00.00]nothing here but signal now
[01:08.40]Static on the second channel
[01:12.80]someone singing out of frame
[01:17.20]if the tape survives the morning
[01:21.60]play it back and read my name
[01:30.00]We were built for open water
[01:34.40]charts we drew and never followed
[01:38.80]hold the line a little longer
[01:43.20]let the dark stay dark and hollow
[01:51.60]Drift
[01:54.00]drift
[01:56.40]nothing here but signal now
[02:13.00]Ultraviolet
[02:17.40]everything you left behind
[02:21.80]turning over in the current
[02:26.20]running quiet, running blind`;

const DEMO_LYRICS: Record<string, LyricLine[]> = {
  'Ultraviolet Drift': parseLrc(DEMO_LRC),
};

export const DEMO_TRACKS: DemoSpec[] = [
  { title: 'Ultraviolet Drift', artist: 'Kalen Voss', album: 'Deep Field', duration: 372, trackNo: 1, year: 2024, bitrate: 1067, format: 'FLAC', genre: 'Ambient / Electronic' },
  { title: 'Halcyon Static', artist: 'Mera', album: 'Paper Cities', duration: 243, trackNo: 2, year: 2023, bitrate: 320, format: 'MPEG', genre: 'Downtempo' },
  { title: 'Low Orbit', artist: 'Kalen Voss', album: 'Deep Field', duration: 347, trackNo: 2, year: 2024, bitrate: 1067, format: 'FLAC', genre: 'Ambient / Electronic' },
  { title: 'Nightglass', artist: 'Aiya Bloom', album: 'Nightglass', duration: 211, trackNo: 1, year: 2025, bitrate: 992, format: 'FLAC', genre: 'Shoegaze' },
  { title: 'Sable', artist: 'Fenlow', album: 'Slow Machines', duration: 440, trackNo: 3, year: 2022, bitrate: 320, format: 'MPEG', genre: 'Downtempo' },
  { title: 'Cassette Weather', artist: 'Mera', album: 'Paper Cities', duration: 298, trackNo: 5, year: 2023, bitrate: 320, format: 'MPEG', genre: 'Downtempo' },
  { title: 'Tessellate', artist: 'Ansel Ward', album: 'Grid Theory', duration: 164, trackNo: 4, year: 2021, bitrate: 256, format: 'M4A', genre: 'IDM' },
  { title: 'Iron Bloom', artist: 'Aiya Bloom', album: 'Nightglass', duration: 309, trackNo: 4, year: 2025, bitrate: 992, format: 'FLAC', genre: 'Shoegaze' },
  { title: 'Slow Machines', artist: 'Fenlow', album: 'Slow Machines', duration: 396, trackNo: 1, year: 2022, bitrate: 320, format: 'MPEG', genre: 'Downtempo' },
  { title: 'Winter Signal', artist: 'Kalen Voss', album: 'Deep Field', duration: 262, trackNo: 6, year: 2024, bitrate: 1067, format: 'FLAC', genre: 'Ambient / Electronic' },
  { title: 'Marble Sky', artist: 'Juno Reyes', album: 'Long Exposure', duration: 315, trackNo: 2, year: 2023, bitrate: 900, format: 'FLAC', genre: 'Post-rock' },
  { title: 'Afterimage', artist: 'Ansel Ward', album: 'Grid Theory', duration: 238, trackNo: 7, year: 2021, bitrate: 256, format: 'M4A', genre: 'IDM' },
];

/** Stable per-album pseudo-random, so a cover always looks the same. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Draws an abstract monochrome sleeve. Deliberately generative rather than a
 * stock image so nothing here is borrowed from anywhere.
 */
function makeCover(album: string): string {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const rnd = seeded(hashString(album));
  const variant = Math.floor(rnd() * 4);

  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, `hsl(0 0% ${26 + rnd() * 16}%)`);
  bg.addColorStop(1, `hsl(0 0% ${6 + rnd() * 8}%)`);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  ctx.globalCompositeOperation = 'lighter';

  if (variant === 0) {
    // concentric arcs
    const cx = size * (0.3 + rnd() * 0.4);
    const cy = size * (0.3 + rnd() * 0.4);
    for (let i = 0; i < 26; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, 14 + i * (10 + rnd() * 5), rnd() * 6, rnd() * 6 + 2);
      ctx.strokeStyle = `rgba(255,255,255,${0.04 + rnd() * 0.16})`;
      ctx.lineWidth = 1 + rnd() * 2.4;
      ctx.stroke();
    }
  } else if (variant === 1) {
    // horizon bands
    for (let i = 0; i < 40; i++) {
      const y = rnd() * size;
      ctx.fillStyle = `rgba(255,255,255,${0.012 + rnd() * 0.05})`;
      ctx.fillRect(0, y, size, 1 + rnd() * 9);
    }
    const glow = ctx.createRadialGradient(size / 2, size * 0.62, 0, size / 2, size * 0.62, size * 0.5);
    glow.addColorStop(0, 'rgba(255,255,255,0.16)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
  } else if (variant === 2) {
    // sparse grid of blocks
    const cells = 8;
    const step = size / cells;
    for (let x = 0; x < cells; x++) {
      for (let y = 0; y < cells; y++) {
        if (rnd() > 0.62) {
          ctx.fillStyle = `rgba(255,255,255,${0.03 + rnd() * 0.2})`;
          ctx.fillRect(x * step + 3, y * step + 3, step - 6, step - 6);
        }
      }
    }
  } else {
    // sweeping curve
    for (let i = 0; i < 22; i++) {
      ctx.beginPath();
      const off = i * 12;
      ctx.moveTo(-20, size * 0.2 + off);
      ctx.bezierCurveTo(size * 0.3, size * 0.1 + off - rnd() * 60, size * 0.7, size * 0.9 + off, size + 20, size * 0.35 + off);
      ctx.strokeStyle = `rgba(255,255,255,${0.03 + rnd() * 0.12})`;
      ctx.lineWidth = 1 + rnd() * 2;
      ctx.stroke();
    }
  }

  ctx.globalCompositeOperation = 'source-over';

  // Grain has to go through a scratch canvas: putImageData *replaces* pixels
  // rather than compositing, so writing low-alpha noise straight onto the
  // sleeve erases everything underneath it.
  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = size;
  grainCanvas.height = size;
  const gctx = grainCanvas.getContext('2d');
  if (gctx) {
    const grain = gctx.createImageData(size, size);
    for (let i = 0; i < grain.data.length; i += 4) {
      const v = Math.random() * 255;
      grain.data[i] = grain.data[i + 1] = grain.data[i + 2] = v;
      grain.data[i + 3] = 255;
    }
    gctx.putImageData(grain, 0, 0);
    ctx.globalAlpha = 0.05;
    ctx.drawImage(grainCanvas, 0, 0);
    ctx.globalAlpha = 1;
  }

  // vignette
  const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.34, size / 2, size / 2, size * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, size, size);

  return canvas.toDataURL('image/jpeg', 0.86);
}

/**
 * Builds demo Tracks that point at real, locally synthesized audio so playback
 * and the analyser run for real â€” only the tags and sleeves are invented.
 */
export function buildDemoLibrary(sources: Track[]): Track[] {
  if (!sources.length) return [];
  const covers = new Map<string, string>();
  const now = Date.now();

  return DEMO_TRACKS.map((spec, i) => {
    if (!covers.has(spec.album)) covers.set(spec.album, makeCover(spec.album));
    const source = sources[i % sources.length];
    return {
      id: `demo-${i.toString().padStart(2, '0')}`,
      path: source.path,
      url: source.url,
      title: spec.title,
      artist: spec.artist,
      album: spec.album,
      duration: spec.duration,
      trackNo: spec.trackNo,
      year: spec.year,
      albumArtist: spec.artist,
      genre: spec.genre,
      lyrics: '',
      syncedLyrics: DEMO_LYRICS[spec.title] ?? [],
      format: spec.format,
      sampleRate: 44100,
      bitrate: spec.bitrate,
      artwork: covers.get(spec.album) ?? null,
      addedAt: now + i * 1000,
    } satisfies Track;
  });
}

