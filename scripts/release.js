// Full release pipeline: clean build -> obfuscate -> hard gate -> package both
// a zip (for self-extracting installs) and an NSIS installer (.exe).
//
// Nothing here touches git or GitHub — that step is handled separately.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function run(cmd, args, extraEnv) {
  console.log(`\n[release] $ ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...extraEnv },
  });
  if (res.status !== 0) {
    console.error(`[release] step failed: ${cmd} ${args.join(' ')}`);
    process.exit(res.status ?? 1);
  }
}

function rmrf(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  console.log(`[release] building ONYX v${pkg.version}`);

  // 1. Clean output — never build a release from a folder that's been sitting
  // around during dev; stale dist/release content is exactly what would let an
  // old debug artifact or source map ride along silently.
  rmrf(path.join(root, 'dist'));
  rmrf(path.join(root, 'release'));

  // 2. Deterministic app icon, regenerated rather than trusted from disk.
  run('node', ['scripts/make-icon.js']);

  // 3. Build main + renderer with dev conveniences (source maps, unminified
  // output) turned off.
  run('node', ['scripts/build-main.js'], { ONYX_RELEASE: '1' });
  run(npx, ['vite', 'build'], { ONYX_RELEASE: '1' });

  // 4. Obfuscate, then verify it actually happened before packaging anything.
  run('node', ['scripts/obfuscate.js']);
  run('node', ['scripts/assert-obfuscated.js']);

  // 5. Package both artifacts from the one verified dist/.
  run(npx, ['electron-builder', '--win', 'nsis', 'zip']);

  const releaseDir = path.join(root, 'release');
  const files = fs.readdirSync(releaseDir).filter((f) => f.endsWith('.zip') || f.endsWith('.exe'));
  console.log('\n[release] built:');
  for (const f of files) {
    const size = fs.statSync(path.join(releaseDir, f)).size;
    console.log(`  ${f}  (${(size / 1024 / 1024).toFixed(1)} MB)`);
  }
}

main();
