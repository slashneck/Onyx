// End-to-end check of portable metadata: edit a track, confirm the sidecar is
// written beside the audio, export a pack, then import that pack into a fresh
// library and confirm everything came back.
const fs = require('node:fs');
const path = require('node:path');

const AUDIO_DIR = process.env.ONYX_TEST_AUDIO;
const OUT_DIR = process.env.ONYX_PORTABLE_DIR || path.join(process.env.TEMP || '.', 'onyx-portable-test');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A 1x1 png, enough to prove artwork survives the trip.
const TEST_ART =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const EDITS = {
  title: 'Portable Round Trip',
  artist: 'Test Artist',
  album: 'Sidecar Sessions',
  albumArtist: 'Test Artist',
  genre: 'Verification',
  year: 2026,
  trackNo: 7,
  artwork: TEST_ART,
  lyrics: 'first line\nsecond line\n\nafter a gap',
  syncedLyrics: [
    { time: 1.5, text: 'first line' },
    { time: 4.25, text: 'second line' },
  ],
};

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures++;
  console.log(`[portable] ${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
}

module.exports = async function run({ win, app }) {
  const evalJs = (code) => win.webContents.executeJavaScript(code, true);
  await sleep(1400);
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Work on a private copy so the shared test audio keeps no sidecar.
  const source = fs.readdirSync(AUDIO_DIR).filter((f) => /\.wav$/i.test(f))[0];
  const working = path.join(OUT_DIR, 'RoundTrip.wav');
  fs.copyFileSync(path.join(AUDIO_DIR, source), working);

  await evalJs(`window.__onyxDebug.reset(); true`);
  await sleep(300);
  await evalJs(`window.__onyxDebug.importAndPlay(${JSON.stringify([working])})`);
  await sleep(900);
  await evalJs(`window.__onyxDebug.pause(); true`);

  const lib = await evalJs(`window.__onyxDebug.library()`);
  check('imported the working copy', lib.length === 1, `${lib.length} track(s)`);
  if (!lib.length) {
    app.exit(1);
    return;
  }
  const id = lib[0].id;

  // --- 1. editing writes a sidecar next to the audio ---
  await evalJs(`window.__onyxDebug.applyEdits(${JSON.stringify(id)}, ${JSON.stringify(EDITS)})`);
  await sleep(900);

  const sidecarPath = working + '.onyx.json';
  check('sidecar written beside the audio', fs.existsSync(sidecarPath), sidecarPath);
  if (fs.existsSync(sidecarPath)) {
    const envelope = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
    check('sidecar carries the title', envelope.edits?.title === EDITS.title, envelope.edits?.title);
    check('sidecar carries timed lyrics', (envelope.edits?.syncedLyrics ?? []).length === 2);
    check('sidecar carries artwork', typeof envelope.edits?.artwork === 'string');
  }

  // --- 2. export a pack ---
  const packPath = path.join(OUT_DIR, 'RoundTrip.onyxpack');
  fs.rmSync(packPath, { force: true });
  const exported = await evalJs(
    `window.onyx.exportPack(${JSON.stringify({
      path: working,
      edits: EDITS,
      suggestedName: 'RoundTrip',
      destination: packPath,
    })})`,
  );
  check('pack exported', exported.ok && fs.existsSync(packPath), exported.reason ?? packPath);

  // --- 3. import it into a clean library, as a different person would ---
  await evalJs(`window.__onyxDebug.reset(); true`);
  await sleep(400);
  const imported = await evalJs(`window.onyx.importPaths(${JSON.stringify([packPath])})`);
  check('pack produced a track', imported.tracks.length === 1, `${imported.tracks.length} track(s)`);

  if (imported.tracks.length) {
    await evalJs(`window.__onyxDebug.addImported(${JSON.stringify(imported)})`);
    await sleep(500);
    const after = await evalJs(`window.__onyxDebug.library()`);
    const t = after[0];
    check('title survived the trip', t.title === EDITS.title, t.title);
    check('artist survived the trip', t.artist === EDITS.artist, t.artist);
    check('album survived the trip', t.album === EDITS.album, t.album);
    check('genre survived the trip', t.genre === EDITS.genre, t.genre);
    check('year survived the trip', t.year === EDITS.year, String(t.year));
    check('artwork survived the trip', typeof t.artwork === 'string' && t.artwork.startsWith('onyx-media://cover/'), t.artwork);
    check('timed lyrics survived the trip', (t.syncedLyrics ?? []).length === 2, JSON.stringify(t.syncedLyrics));
    check('line breaks in plain lyrics survived the trip', t.lyrics === EDITS.lyrics, JSON.stringify(t.lyrics));
    check('audio is playable', typeof t.url === 'string' && t.url.startsWith('onyx-media://'));
  }

  // --- 4. a hostile manifest must be rejected, not trusted ---
  const AdmZip = require(path.join(__dirname, '..', '..', 'node_modules', 'adm-zip'));
  const evil = new AdmZip();
  evil.addFile('audio.wav', fs.readFileSync(working));
  evil.addFile(
    'onyx.json',
    Buffer.from(
      JSON.stringify({
        onyx: 1,
        edits: { title: 'x'.repeat(9000), artwork: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', year: 999999 },
      }),
      'utf8',
    ),
  );
  const evilPath = path.join(OUT_DIR, 'Hostile.onyxpack');
  evil.writeZip(evilPath);

  const evilImport = await evalJs(`window.onyx.importPaths(${JSON.stringify([evilPath])})`);
  const evilEdits = Object.values(evilImport.edits)[0] ?? {};
  check('over-long title is clamped', !evilEdits.title || evilEdits.title.length <= 2000, String(evilEdits.title?.length));
  check('svg artwork is rejected', evilEdits.artwork === undefined, String(evilEdits.artwork));
  check('out-of-range year is dropped', evilEdits.year === undefined, String(evilEdits.year));

  console.log(`[portable] RESULT: ${failures === 0 ? 'PASS' : `${failures} failure(s)`}`);
  app.exit(failures === 0 ? 0 : 1);
};
