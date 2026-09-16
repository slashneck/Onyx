// Two-phase check: phase 1 sets up state and exits, phase 2 asserts it came back.
// Also reports what the Windows media session was handed.
const fs = require('node:fs');
const path = require('node:path');

const AUDIO_DIR = process.env.ONYX_TEST_AUDIO;
const PHASE = process.env.ONYX_PHASE || '1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MEDIA_SESSION_JS = `(() => {
  const ms = navigator.mediaSession;
  const m = ms && ms.metadata;
  return {
    available: Boolean(ms),
    playbackState: ms ? ms.playbackState : null,
    title: m ? m.title : null,
    artist: m ? m.artist : null,
    album: m ? m.album : null,
    artworkCount: m && m.artwork ? m.artwork.length : 0,
  };
})()`;

module.exports = async function run({ win, app }) {
  await sleep(1500);

  if (PHASE === '1') {
    await win.webContents.executeJavaScript(`window.__onyxDebug.reset(); true`, true);
    await sleep(300);
    const files = fs
      .readdirSync(AUDIO_DIR)
      .filter((f) => /\.(mp3|wav|m4a|flac|ogg)$/i.test(f))
      .map((f) => path.join(AUDIO_DIR, f));
    await win.webContents.executeJavaScript(`window.__onyxDebug.importAndPlay(${JSON.stringify(files)})`, true);
    await sleep(2500);

    // Set some distinctive state to look for on the next launch.
    await win.webContents.executeJavaScript(
      `(() => {
         const s = window.__onyxDebug;
         s.setMode('radial');
         s.setState({ volume: 0.42, shuffle: true, repeat: 'all' });
         s.seek(12.5);
         return true;
       })()`,
      true,
    );
    await sleep(1500);

    const ms = await win.webContents.executeJavaScript(MEDIA_SESSION_JS, true);
    console.log('[persist] phase1 media session:', JSON.stringify(ms));
    console.log('[persist] phase1 saved:', JSON.stringify(await win.webContents.executeJavaScript(`window.__onyxDebug.report()`, true)));

    // Give the debounced writer time to flush.
    await sleep(1800);
    app.exit(0);
    return;
  }

  const report = await win.webContents.executeJavaScript(`window.__onyxDebug.report()`, true);
  const settings = await win.webContents.executeJavaScript(`window.__onyxDebug.settings()`, true);
  console.log('[persist] phase2 restored report:', JSON.stringify(report));
  console.log('[persist] phase2 restored settings:', JSON.stringify(settings));

  const ok =
    report.libraryCount > 0 &&
    settings.visualizerId === 'radial' &&
    settings.shuffle === true &&
    settings.repeat === 'all' &&
    Math.abs(settings.volume - 0.42) < 0.01 &&
    report.position > 10 &&
    report.playing === false;
  console.log('[persist] RESULT:', ok ? 'PASS' : 'FAIL');
  app.exit(ok ? 0 : 1);
};
