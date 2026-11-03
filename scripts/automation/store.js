// Marketing capture harness.
//
// Drives the real app to each key screen using the debug hook, captures clean
// window shots, then composes each into a 1920x1080 store frame. Nothing here
// touches the user's own music: the library is the fictional demo set from
// src/demoLibrary.ts, backed by synthesized audio.
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');

const AUDIO_DIR = process.env.ONYX_TEST_AUDIO;
const OUT = process.env.ONYX_STORE_DIR || path.join(__dirname, '..', '..', 'store');
const WINDOW_OUT = path.join(OUT, 'window');
const COMPOSER = path.join(__dirname, '..', 'store', 'composer.html');

const SHOT_W = 1440;
const SHOT_H = 900;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Each screen: how to set the app up, and the copy that wraps it. */
const FRAMES = [
  {
    file: '01-spectrum',
    setup: `d.setMode('spectrum'); d.setView('library'); d.setSidebar(true); d.seek(141);`,
    settle: 2600,
    head: 'Your music,',
    headDim: 'made visible',
    sub: 'A local player built around the visuals. Real-time frequency analysis, drawn on a canvas that gets the whole window.',
    tags: ['Seven| visualizers', 'Local| files only', 'No| accounts'],
  },
  {
    file: '02-particles',
    setup: `d.setMode('particles'); d.seek(96);`,
    settle: 3000,
    head: 'Reacts to',
    headDim: 'every beat',
    sub: 'Onset detection watches the whole spectrum, so transients register even on heavily compressed masters.',
    tags: ['Spectral| flux', 'Beat| shockwaves', '60| fps'],
  },
  {
    file: '03-radial',
    setup: `d.setMode('radial'); d.seek(188);`,
    settle: 2600,
    head: 'Eight ways',
    headDim: 'to watch',
    sub: 'Spectrum, Particles, Waveform, Radial, Cascade, Orbits, Mirage and Lyrics. Switch instantly with a number key.',
    tags: ['Swappable| modes', 'Modular| engine', 'Instant| switching'],
  },
  {
    file: '04-dots',
    setup: `d.setMode('dots'); d.seek(214);`,
    settle: 3600,
    head: 'Pictures made',
    headDim: 'of music',
    sub: 'Mirage turns a landscape, your cover or your own image into hundreds of thousands of dots that move with the track.',
    tags: ['True| stereo', 'Analogue| ballistics', 'Peak| hold'],
  },
  {
    file: '05-orbits',
    setup: `d.setMode('orbits'); d.seek(268);`,
    settle: 3000,
    head: 'Motion with',
    headDim: 'a sense of depth',
    sub: 'Every frequency band gets a satellite. Energy pushes it wider and faster, so the whole system breathes with the track.',
    tags: ['Per-band| orbits', 'Trails| and depth', 'Beat| driven'],
  },
  {
    file: '06-cascade',
    setup: `d.setMode('cascade'); d.setColorMode(true); d.seek(304);`,
    settle: 3400,
    head: 'Colour,',
    headDim: 'only if you want it',
    sub: 'Cascade paints a scrolling spectrogram of the last few seconds. One key turns it monochrome again.',
    tags: ['Spectrogram| history', 'Optional| palette', 'One| keystroke'],
    after: `d.setColorMode(false);`,
  },
  {
    file: '07-immersive',
    setup: `d.setMode('spectrum'); d.setImmersive(true); d.seek(158);`,
    settle: 2600,
    head: 'Fill',
    headDim: 'the screen',
    sub: 'Immersive mode drops the chrome and keeps the transport. The overlay fades out on its own while the music plays.',
    tags: ['Immersive| mode', 'True| fullscreen', 'Auto-hiding| UI'],
    after: `d.setImmersive(false);`,
  },
  {
    file: '08-private',
    setup: `d.pause(); d.reset(); d.setMode('spectrum'); d.setSidebar(true);`,
    settle: 1400,
    head: 'Stays on',
    headDim: 'this machine',
    sub: 'No accounts, no cloud, no streaming, no telemetry. Your library is a file on your own disk. Lyric search only runs when you click it.',
    tags: ['No| telemetry', 'Local| library', 'Yours| alone'],
  },
];

async function capture(win, file) {
  const image = await win.webContents.capturePage();
  await fs.promises.writeFile(file, image.toPNG());
  console.log('[store]', file);
}

module.exports = async function run({ win, app }) {
  fs.mkdirSync(WINDOW_OUT, { recursive: true });

  const evalJs = (code) => win.webContents.executeJavaScript(code, true);

  // Clean, fixed capture size — no dev tools, no debug chrome.
  win.setMenuBarVisibility(false);
  win.unmaximize();
  win.setSize(SHOT_W, SHOT_H);
  win.center();
  await sleep(900);

  // Load the fictional demo library and start the headline track.
  const files = fs
    .readdirSync(AUDIO_DIR)
    .filter((f) => /\.wav$/i.test(f))
    .map((f) => path.join(AUDIO_DIR, f));
  const count = await evalJs(`window.__onyxDebug.loadDemoLibrary(${JSON.stringify(files)})`);
  console.log('[store] demo library tracks:', count);

  await evalJs(`window.__onyxDebug.playById('demo-00')`);
  await evalJs(`window.__onyxDebug.setState({ volume: 0.72 })`);
  await sleep(2200);

  // --- pass 1: clean window captures ---
  for (const frame of FRAMES) {
    await evalJs(`(() => { const d = window.__onyxDebug; ${frame.setup} return true; })()`);
    await sleep(frame.settle);
    frame.shotPath = path.join(WINDOW_OUT, `${frame.file}.png`);
    await capture(win, frame.shotPath);
    if (frame.after) await evalJs(`(() => { const d = window.__onyxDebug; ${frame.after} return true; })()`);
  }

  // --- pass 2: compose store frames ---
  const composer = new BrowserWindow({
    width: 1920,
    height: 1080,
    show: false,
    frame: false,
    backgroundColor: '#000000',
    webPreferences: { offscreen: false },
  });
  await composer.loadFile(COMPOSER);
  await sleep(700);

  for (const frame of FRAMES) {
    await composer.webContents.executeJavaScript(
      `window.render(${JSON.stringify({
        head: frame.head,
        headDim: frame.headDim,
        sub: frame.sub,
        tags: frame.tags,
        shot: frame.shotPath,
      })})`,
      true,
    );
    await sleep(450);
    const image = await composer.webContents.capturePage();
    const out = path.join(OUT, `${frame.file}.png`);
    await fs.promises.writeFile(out, image.toPNG());
    console.log('[store] composed', out);
  }

  composer.destroy();
  await sleep(300);
  app.exit(0);
};
