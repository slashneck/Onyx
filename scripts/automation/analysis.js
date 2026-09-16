// Checks the analysis core against ground truth: the synthetic test tracks are
// generated at a known tempo, so the estimator's answer is verifiable.
const fs = require('node:fs');
const path = require('node:path');

const AUDIO_DIR = process.env.ONYX_TEST_AUDIO;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Filename -> the BPM it was generated at. */
const EXPECTED = [
  { match: /120bpm/i, bpm: 120 },
  { match: /140bpm/i, bpm: 140 },
];

module.exports = async function run({ win, app }) {
  await sleep(1400);
  await win.webContents.executeJavaScript(`window.__onyxDebug.reset(); true`, true);
  await sleep(300);

  const files = fs
    .readdirSync(AUDIO_DIR)
    .filter((f) => /\.wav$/i.test(f))
    .map((f) => path.join(AUDIO_DIR, f));

  await win.webContents.executeJavaScript(`window.__onyxDebug.importAndPlay(${JSON.stringify(files)})`, true);
  await sleep(500);

  const library = await win.webContents.executeJavaScript(`window.__onyxDebug.library()`, true);
  let failures = 0;

  for (const track of library) {
    const expected = EXPECTED.find((e) => e.match.test(track.title));
    if (!expected) continue;

    await win.webContents.executeJavaScript(`window.__onyxDebug.playById(${JSON.stringify(track.id)})`, true);
    await sleep(600);
    const res = await win.webContents.executeJavaScript(`window.__onyxDebug.tempo(14)`, true);

    // Half/double time is a musically valid reading, so accept the octave.
    const ratios = [1, 0.5, 2];
    const err = Math.min(...ratios.map((r) => Math.abs(res.settledBpm - expected.bpm * r)));
    const ok = res.settledBpm > 0 && err <= 3;
    if (!ok) failures++;

    console.log(
      `[analysis] ${ok ? 'PASS' : 'FAIL'} ${track.title}\n` +
        `           expected ${expected.bpm} bpm, measured ${res.settledBpm} (err ${err.toFixed(2)}), ` +
        `confidence ${res.confidence}\n` +
        `           loudness ${res.loudness} peakL ${res.peakL} peakR ${res.peakR} ` +
        `centroid ${res.centroid} width ${res.stereoWidth} silent ${res.silent}`,
    );
  }

  // Silence handling: pausing must settle everything to zero rather than leave
  // the analyser twitching on noise.
  await win.webContents.executeJavaScript(`window.__onyxDebug.pause(); true`, true);
  await sleep(1200);
  const quiet = await win.webContents.executeJavaScript(
    `(() => { const f = window.__onyxDebug.frame(); return { silent: f.silent, level: f.level, bands: f.bandsMax }; })()`,
    true,
  );
  console.log('[analysis] paused ->', JSON.stringify(quiet));
  if (!quiet.silent || quiet.bands > 0.02) {
    console.log('[analysis] FAIL silence did not settle');
    failures++;
  }

  console.log(`[analysis] RESULT: ${failures === 0 ? 'PASS' : `${failures} failure(s)`}`);
  app.exit(failures === 0 ? 0 : 1);
};
