// Verifies real-world format handling: metadata, decode, and live analysis.
const fs = require('node:fs');
const path = require('node:path');

const AUDIO_DIR = process.env.ONYX_TEST_AUDIO;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async function run({ win, app }) {
  await sleep(1400);
  await win.webContents.executeJavaScript(`window.__onyxDebug.reset(); true`, true);
  await sleep(300);

  const files = fs
    .readdirSync(AUDIO_DIR)
    .filter((f) => /\.(mp3|flac|wav|m4a|ogg|opus)$/i.test(f))
    .map((f) => path.join(AUDIO_DIR, f));

  await win.webContents.executeJavaScript(`window.__onyxDebug.importAndPlay(${JSON.stringify(files)})`, true);
  const tracks = await win.webContents.executeJavaScript(`window.__onyxDebug.library()`, true);

  console.log('[formats] parsed metadata:');
  for (const t of tracks) {
    console.log(
      `  ${path.extname(t.path).padEnd(6)} container=${String(t.format).padEnd(8)} ` +
        `dur=${t.duration.toFixed(1).padStart(7)}s rate=${t.sampleRate ?? '-'} ` +
        `bitrate=${t.bitrate ?? '-'} art=${t.artwork ? 'yes' : 'no'} | ${t.artist} — ${t.title}`,
    );
  }

  // Decoder availability for formats not present on this machine.
  const support = await win.webContents.executeJavaScript(
    `(() => {
       const a = document.createElement('audio');
       const types = ['audio/mpeg','audio/flac','audio/wav','audio/mp4; codecs="mp4a.40.2"','audio/ogg; codecs=vorbis','audio/ogg; codecs=opus'];
       const out = {};
       for (const t of types) out[t] = a.canPlayType(t) || 'no';
       return out;
     })()`,
    true,
  );
  console.log('[formats] decoder support:', JSON.stringify(support, null, 2));

  // Actually play each one and confirm the analyser sees signal.
  for (const t of tracks) {
    await win.webContents.executeJavaScript(`window.__onyxDebug.playById(${JSON.stringify(t.id)})`, true);
    await sleep(2500);
    const s = await win.webContents.executeJavaScript(`window.__onyxDebug.sample()`, true);
    console.log(
      `[formats] ${path.extname(t.path).padEnd(6)} playing=${s.playing} ` +
        `avgLevel=${s.avgLevel} spread=${s.levelSpread} beats=${s.beatsInWindow} ` +
        `canvasLit=${s.canvas.litRatio.toFixed(3)}`,
    );
  }

  app.exit(0);
};
