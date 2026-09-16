// One-off: prints the vertical luminance profile of the cascade canvas over time.
const fs = require('node:fs');
const path = require('node:path');

const AUDIO_DIR = process.env.ONYX_TEST_AUDIO;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE_JS = `window.__onyxDebug.profile(12)`;

module.exports = async function run({ win, app }) {
  await sleep(1200);
  const files = fs.readdirSync(AUDIO_DIR).filter((f) => /\.wav$/i.test(f)).map((f) => path.join(AUDIO_DIR, f));
  await win.webContents.executeJavaScript(`window.__onyxDebug.reset(); true`, true);
  await sleep(400);
  await win.webContents.executeJavaScript(`window.__onyxDebug.importAndPlay(${JSON.stringify(files)})`, true);
  await sleep(2000);
  console.log('[profile] report', JSON.stringify(await win.webContents.executeJavaScript(`window.__onyxDebug.report()`, true)));
  await win.webContents.executeJavaScript(`window.__onyxDebug.setMode('cascade'); true`, true);

  for (const t of [2, 5, 9, 14, 20]) {
    await sleep(t === 2 ? 2000 : 3000);
    const prof = await win.webContents.executeJavaScript(PROFILE_JS, true);
    console.log(`[profile] t≈${t}s top→bottom:`, JSON.stringify(prof));
  }
  app.exit(0);
};
