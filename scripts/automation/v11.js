// Covers the 1.1 work end to end on synthetic files: lyric timing, keyboard sync
// with real key events, cached covers, the lyric search, and the new visuals.
// Run via: ONYX_AUTOMATION=<this file> electron .
const fs = require('node:fs');
const path = require('node:path');
const { nativeImage } = require('electron');

const AUDIO_DIR = process.env.ONYX_TEST_AUDIO;
const OUT_DIR = process.env.ONYX_SHOT_DIR || path.join(__dirname, '..', '..', 'shots');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;

function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`[v11] ${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ` (${detail})` : ''}`);
}

/** A colourful made-up cover, so nothing real ends up in a test or a screenshot. */
function makeCover(size) {
  const bitmap = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size - 0.5;
      const v = y / size - 0.5;
      const r = Math.sqrt(u * u + v * v);
      const ring = 0.5 + 0.5 * Math.sin(r * 46);
      const disc = r < 0.3 ? 1 : 0.32;
      const i = (y * size + x) * 4;
      // nativeImage bitmaps are BGRA.
      bitmap[i] = Math.round(255 * disc * (0.3 + 0.7 * (1 - y / size)) * ring);
      bitmap[i + 1] = Math.round(120 * disc * ring);
      bitmap[i + 2] = Math.round(255 * disc * (x / size));
      bitmap[i + 3] = 255;
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width: size, height: size }).toPNG();
}

/** An MP3 of silent frames with the image as an ID3v2.3 APIC frame. */
function makeTaggedMp3(file, cover, title) {
  const synchsafe = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
  const textFrame = (id, text) => {
    const body = Buffer.concat([Buffer.from([0]), Buffer.from(text, 'latin1')]);
    const head = Buffer.alloc(10);
    head.write(id, 0, 'latin1');
    head.writeUInt32BE(body.length, 4);
    return Buffer.concat([head, body]);
  };
  const apicBody = Buffer.concat([Buffer.from('\0image/png\0\x03\0', 'latin1'), cover]);
  const apicHead = Buffer.alloc(10);
  apicHead.write('APIC', 0, 'latin1');
  apicHead.writeUInt32BE(apicBody.length, 4);
  const frames = Buffer.concat([textFrame('TIT2', title), textFrame('TPE1', 'Test Signal'), apicHead, apicBody]);
  const id3 = Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), synchsafe(frames.length), frames]);

  // MPEG1 Layer III, 128 kbps, 44.1 kHz: 417 bytes a frame.
  const frame = Buffer.alloc(417);
  frame.writeUInt32BE(0xfffb9000, 0);
  const audio = Buffer.concat(new Array(400).fill(frame));
  fs.writeFileSync(file, Buffer.concat([id3, audio]));
}

module.exports = async function run({ win, app }) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const shot = async (name) => {
    const image = await win.webContents.capturePage();
    await fs.promises.writeFile(path.join(OUT_DIR, `${name}.png`), image.toPNG());
  };
  const key = async (keyCode) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
    await sleep(60);
  };
  const clickButton = (label) =>
    js(`(() => {
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(label)});
      if (b) b.click();
      return Boolean(b);
    })()`);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  win.setContentSize(1440, 900);
  win.show();
  win.focus();
  await sleep(1400);
  await js(`window.__onyxDebug.reset(); true`);
  await sleep(300);

  const work = path.join(app.getPath('temp'), 'onyx-v11-files');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });

  // --- 1. embedded art + an .lrc beside the file ---
  const coverPng = makeCover(1000);
  const mp3 = path.join(work, 'Tagged Signal.mp3');
  makeTaggedMp3(mp3, coverPng, 'Tagged Signal');
  fs.writeFileSync(path.join(work, 'Tagged Signal.lrc'), '[ar:Nobody]\n[00:01.00]First beside line\n[00:02.50]Second beside line\n');

  const wavs = fs
    .readdirSync(AUDIO_DIR)
    .filter((f) => /\.wav$/i.test(f))
    .map((f) => path.join(AUDIO_DIR, f));
  await js(`window.__onyxDebug.importAndPlay(${JSON.stringify([...wavs, mp3])})`);
  await sleep(800);

  const library = await js(`window.__onyxDebug.library()`);
  const tagged = library.find((t) => t.title === 'Tagged Signal');
  check('tagged mp3 imported', Boolean(tagged));
  check('embedded cover goes to the cache', tagged?.artwork?.startsWith('onyx-media://cover/'), tagged?.artwork);
  check('.lrc beside the song is picked up', tagged?.syncedLyrics?.length === 2, JSON.stringify(tagged?.syncedLyrics));

  const sizes = await js(`(async () => {
    const base = ${JSON.stringify(tagged?.artwork ?? '')};
    const out = {};
    for (const [name, url] of [['full', base], ['w96', base + '?size=96'], ['w512', base + '?size=512']]) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = url;
      await img.decode();
      out[name] = img.naturalWidth;
    }
    return out;
  })()`);
  check('full cover keeps its resolution', sizes.full === 1000, JSON.stringify(sizes));
  check('thumbnails are served small', sizes.w96 === 96 && sizes.w512 === 512);

  const readable = await js(`(async () => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = ${JSON.stringify(tagged?.artwork ?? '')};
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, 8, 8);
    try { g.getImageData(0, 0, 8, 8); return true; } catch (e) { return String(e); }
  })()`);
  check('canvas can read cached covers', readable === true, readable);

  // --- 2. a track with only some lines timed must keep all of them ---
  const merged = await js(`window.__onyxDebug.draftLines('one\\ntwo\\nthree\\nfour', [{ time: 1, text: 'one' }, { time: 3, text: 'three' }])`);
  check('partly timed lyrics keep every line', merged.length === 4, JSON.stringify(merged));
  check('timed lines keep their times', merged[0].time === 1 && merged[2].time === 3 && merged[1].time < 0);

  // --- 3. keyboard sync with real key events ---
  const beat = library.find((t) => /120bpm/i.test(t.title));
  await js(`(() => {
    const d = window.__onyxDebug;
    d.applyEdits(${JSON.stringify(beat.id)}, { lyrics: 'Line one of the test\\nLine two of the test\\nLine three of the test\\nLine four of the test' });
    d.playById(${JSON.stringify(beat.id)});
    d.openEditor(${JSON.stringify(beat.id)}, 'lyrics');
    return true;
  })()`);
  // Pausing has to wait for playback to have actually started.
  await sleep(700);
  await js(`window.__onyxDebug.pause(); true`);
  await sleep(200);
  await shot('10-editor-lyrics');
  check('sync button found', await clickButton('Sync with keyboard'));
  await sleep(400);
  await shot('11-sync-start');
  win.webContents.focus();
  await key('Space');
  await sleep(900);
  await key('Space');
  await sleep(700);
  await key('Space');
  await sleep(700);
  await key('Space');
  // An undo right away must not land before the lines already stamped.
  await key('Backspace');
  await sleep(100);
  await key('Space');
  await sleep(500);
  await shot('12-sync-running');
  await key('Space');
  await sleep(300);
  await key('Escape');
  await sleep(400);
  await shot('13-sync-done');
  check('Esc ends the sync, not the editor', await js(`Boolean(document.querySelector('.editor'))`));
  check('save button found', await clickButton('Save'));
  await sleep(500);
  const afterSync = (await js(`window.__onyxDebug.library()`)).find((t) => t.id === beat.id);
  const times = (afterSync.syncedLyrics ?? []).map((l) => l.time);
  check('sync timed every line', times.length === 4, JSON.stringify(times));
  check('sync times go forward', times.every((t, i) => i === 0 || t > times[i - 1]), JSON.stringify(times));
  check(
    'lines stay in the order they were written',
    ['one', 'two', 'three', 'four'].every((word, i) => afterSync.syncedLyrics[i]?.text.includes(word)),
    afterSync.syncedLyrics.map((l) => l.text).join(' / '),
  );
  check('plain text survived', (afterSync.lyrics ?? '').includes('Line four'));

  // --- 4. lyric search (title and artist of a well known public song) ---
  const found = await js(`window.onyx.findLyrics({ title: 'Yesterday', artist: 'The Beatles' })`);
  check('lyric search answers', found.ok === true && found.matches.length > 0, found.ok ? `${found.matches.length} matches` : found.reason);

  // --- 5. the audio signals on a heavily limited master ---
  const loud = library.find((t) => /Loud Master/i.test(t.title));
  await js(`window.__onyxDebug.setMode('spectrum'); window.__onyxDebug.playById(${JSON.stringify(loud.id)}); true`);
  await sleep(3000);
  const loudStats = await js(`window.__onyxDebug.liveStats(6)`);
  console.log('[v11] loud master', JSON.stringify(loudStats));
  check('loud master still moves the contrast signal', loudStats.liveSwing > 0.08, loudStats.liveSwing);
  check('loud master: live moves more than bands', loudStats.liveSwing >= loudStats.bandSwing);
  check('loud master: kick reaches the top', loudStats.kickMax > 0.5, loudStats.kickMax);

  // --- 6. visuals ---
  const artDataUrl = `data:image/png;base64,${coverPng.toString('base64')}`;
  const stored = await js(`window.onyx.storeCover(${JSON.stringify(artDataUrl)})`);
  await js(`window.__onyxDebug.applyEdits(${JSON.stringify(beat.id)}, { artwork: ${JSON.stringify(stored)} }); window.__onyxDebug.playById(${JSON.stringify(beat.id)}); true`);
  await sleep(1500);
  await js(`window.__onyxDebug.setMode('dots'); true`);
  for (const scene of ['peaks', 'tide', 'forest', 'cat', 'cover']) {
    await js(`window.__onyxDebug.setDotScene('${scene}'); true`);
    await sleep(3200);
    await shot(`20-dots-${scene}`);
  }
  await js(`window.__onyxDebug.setDotScene('peaks'); window.__onyxDebug.setDotColor(false); true`);
  await sleep(3000);
  await shot('21-dots-mono');
  await js(`window.__onyxDebug.setDotColor(true); true`);
  await sleep(600);
  console.log('[v11] fps dots', await js(`window.__onyxDebug.fps(3)`));

  await js(`window.__onyxDebug.setDotScene('tide'); window.__onyxDebug.pause(); true`);
  await sleep(4500);
  await shot('22-dots-silent');
  await js(`window.__onyxDebug.playById(${JSON.stringify(beat.id)}); true`);
  await sleep(800);

  await js(`window.__onyxDebug.setDotImage(${JSON.stringify(stored)}); window.__onyxDebug.setDotScene('image'); true`);
  await sleep(3000);
  await shot('22-dots-image');

  await js(`window.__onyxDebug.setDotScene('cat'); window.__onyxDebug.playById(${JSON.stringify(loud.id)}); true`);
  await sleep(3200);
  await shot('22-dots-cat-loud');

  await js(`window.__onyxDebug.setMode('particles'); true`);
  await sleep(1500);
  await shot('23-particles-loud');
  await js(`window.__onyxDebug.playById(${JSON.stringify(beat.id)}); true`);
  await sleep(1900);
  await shot('23-particles-a');
  await sleep(1137);
  await shot('23-particles-b');
  console.log('[v11] fps particles', await js(`window.__onyxDebug.fps(3)`));

  await js(`window.__onyxDebug.setMode('radial'); true`);
  await sleep(2200);
  await shot('24-radial-a');
  await sleep(817);
  await shot('24-radial-b');
  await js(`window.__onyxDebug.playById(${JSON.stringify(loud.id)}); true`);
  await sleep(2400);
  await shot('24-radial-loud');
  console.log('[v11] fps radial', await js(`window.__onyxDebug.fps(3)`));

  await js(`window.__onyxDebug.setLyricsCover(false); window.__onyxDebug.setMode('lyrics'); true`);
  await sleep(1800);
  await shot('25-lyrics-plain-layout');
  await js(`window.__onyxDebug.setLyricsCover(true); true`);
  await sleep(1400);
  await shot('26-cover-view');

  await js(`window.__onyxDebug.playById(${JSON.stringify(loud.id)}); window.__onyxDebug.applyEdits(${JSON.stringify(loud.id)}, { artwork: ${JSON.stringify(stored)}, lyrics: 'A line with no time\\nAnother plain line\\n\\nA third after a gap' }); true`);
  await sleep(1400);
  await shot('27-cover-plain-lyrics');
  await js(`window.__onyxDebug.applyEdits(${JSON.stringify(loud.id)}, { lyrics: '' }); true`);
  await sleep(1000);
  await shot('28-cover-no-lyrics');

  // --- 7. what ends up on disk ---
  await js(`window.__onyxDebug.pause(); true`);
  await sleep(5600);
  const statePath = path.join(app.getPath('userData'), 'onyx-state.json');
  const stateText = fs.readFileSync(statePath, 'utf8');
  check('no images inside the state file', !stateText.includes('data:image'), `${stateText.length} chars`);
  const cacheDir = path.join(app.getPath('userData'), 'covers');
  check('cover cache has files', fs.existsSync(cacheDir) && fs.readdirSync(cacheDir).length > 0);

  fs.rmSync(work, { recursive: true, force: true });
  console.log(`[v11] RESULT: ${failures === 0 ? 'PASS' : `${failures} failure(s)`}`);
  app.exit(failures === 0 ? 0 : 1);
};
