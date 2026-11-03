// Dev harness: loads test audio, plays it, and captures each visualizer mode.
// Run via: ONYX_AUTOMATION=<this file> electron .
const fs = require('node:fs');
const path = require('node:path');

const AUDIO_DIR = process.env.ONYX_TEST_AUDIO;
const OUT_DIR = process.env.ONYX_SHOT_DIR || path.join(__dirname, '..', '..', 'shots');
const MODES = ['spectrum', 'particles', 'waveform', 'radial', 'cascade', 'orbits', 'dots', 'lyrics'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function capture(win, name) {
  const image = await win.webContents.capturePage();
  const file = path.join(OUT_DIR, `${name}.png`);
  await fs.promises.writeFile(file, image.toPNG());
  console.log('[shot]', file);
}

async function evalJs(win, code) {
  return win.webContents.executeJavaScript(code, true);
}

module.exports = async function run({ win, app }) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await sleep(1400);

  // 1. empty state, before anything is loaded
  await evalJs(win, `window.__onyxDebug.reset(); true`);
  await sleep(700);
  await capture(win, '01-empty');

  // 2. import the generated test tracks
  const files = fs
    .readdirSync(AUDIO_DIR)
    .filter((f) => /\.(wav|mp3|flac|m4a|ogg)$/i.test(f))
    .map((f) => path.join(AUDIO_DIR, f));
  const imported = await evalJs(win, `window.__onyxDebug.importAndPlay(${JSON.stringify(files)})`);
  console.log('[shot] imported', imported, 'tracks');

  // Let playback settle so the analyser has real data before the first frame.
  await sleep(2600);

  const stats = [];
  for (const mode of MODES) {
    await evalJs(win, `window.__onyxDebug.setMode(${JSON.stringify(mode)}); true`);
    // Cascade and particles build up state over time; give every mode a beat.
    await sleep(2600);
    const s = await evalJs(win, `window.__onyxDebug.sample()`);
    stats.push({ mode, ...s });
    await capture(win, `02-${mode}`);
  }

  // 2b. cascade in colour mode — the one place ONYX leaves monochrome
  await evalJs(win, `window.__onyxDebug.setMode('cascade'); window.__onyxDebug.setColorMode(true); true`);
  await sleep(3200);
  await capture(win, '02-cascade-color');
  await evalJs(win, `window.__onyxDebug.setColorMode(false); true`);

  // 3. paused state + library populated
  await evalJs(win, `window.__onyxDebug.setMode('spectrum'); true`);
  await sleep(900);
  await capture(win, '03-spectrum-wide');

  // 4. immersive (chrome hidden)
  await evalJs(win, `window.__onyxDebug.setImmersive(true); true`);
  await sleep(1800);
  await capture(win, '04-immersive');
  await evalJs(win, `window.__onyxDebug.setImmersive(false); true`);

  // 5. queue view
  await evalJs(win, `window.__onyxDebug.setView('queue'); true`);
  await sleep(600);
  await capture(win, '05-queue');

  // 6. removing the playing track must not leave it loaded in the element
  const deleteCheck = await evalJs(
    win,
    `(async () => {
       const d = window.__onyxDebug;
       const before = d.report();
       const lib = d.library();
       for (const t of lib.slice()) d.removeById(t.id);
       await new Promise((r) => setTimeout(r, 400));
       const after = d.report();
       return { beforeTitle: before.currentTitle, after };
     })()`,
  );
  console.log('[shot] delete-while-playing:', JSON.stringify(deleteCheck));

  const report = await evalJs(win, `window.__onyxDebug.report()`);
  fs.writeFileSync(path.join(OUT_DIR, 'report.json'), JSON.stringify({ stats, report }, null, 2));
  console.log('[shot] report', JSON.stringify({ stats, report }, null, 2));

  await sleep(400);
  app.exit(0);
};
