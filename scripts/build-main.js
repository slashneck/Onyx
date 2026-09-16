// Bundles the Electron main + preload with esbuild.
const esbuild = require('esbuild');
const path = require('path');

const root = path.resolve(__dirname, '..');
const watch = process.argv.includes('--watch');
// A shipped build never carries a source map or dev-friendly formatting —
// both make a compiled binary far easier to read straight out of the box,
// before obfuscation even enters into it.
const release = process.env.ONYX_RELEASE === '1';

/** @type {import('esbuild').BuildOptions} */
const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: !release,
  minify: release,
  // electron-updater reads app-update.yml from the packaged resources at
  // runtime, so it has to stay a real dependency rather than be inlined.
  external: ['electron', 'music-metadata', 'electron-updater'],
  logLevel: 'info',
};

async function run() {
  const configs = [
    {
      ...common,
      entryPoints: [path.join(root, 'electron/main.ts')],
      outfile: path.join(root, 'dist/main/main.js'),
    },
    {
      ...common,
      entryPoints: [path.join(root, 'electron/preload.ts')],
      outfile: path.join(root, 'dist/main/preload.js'),
    },
  ];

  if (watch) {
    for (const c of configs) {
      const ctx = await esbuild.context(c);
      await ctx.watch();
    }
    console.log('[build-main] watching');
  } else {
    await Promise.all(configs.map((c) => esbuild.build(c)));
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
