// Builds, then runs the app under one of the automation harnesses.
// Usage: node scripts/run-automation.js <screenshots|formats|persistence|profile>
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const name = process.argv[2] || 'screenshots';
const script = path.join(root, 'scripts/automation', `${name}.js`);

if (!fs.existsSync(script)) {
  console.error(`no such harness: ${script}`);
  process.exit(1);
}

const audioDir = process.env.ONYX_TEST_AUDIO || path.join(root, 'test-audio');
if (!fs.existsSync(audioDir)) {
  console.log('generating test audio in', audioDir);
  spawnSync(process.execPath, [path.join(root, 'scripts/make-test-audio.js'), audioDir], { stdio: 'inherit' });
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const build = spawnSync(npm, ['run', 'build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
if (build.status !== 0) process.exit(build.status ?? 1);

const electron = require('electron');
const res = spawnSync(electron, ['.'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    ONYX_AUTOMATION: script,
    ONYX_TEST_AUDIO: audioDir,
    ONYX_SHOT_DIR: process.env.ONYX_SHOT_DIR || path.join(root, 'shots'),
  },
});
process.exit(res.status ?? 1);
