// Dev runner: vite dev server + esbuild watch + electron.
const { spawn } = require('node:child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const procs = [];

function run(cmd, args, opts = {}) {
  const p = spawn(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', ...opts });
  procs.push(p);
  return p;
}

function shutdown() {
  for (const p of procs) {
    try {
      p.kill();
    } catch {
      /* already gone */
    }
  }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

async function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`dev server did not start: ${url}`);
}

async function main() {
  run(npx, ['vite', '--port', '5174', '--strictPort']);
  run('node', [path.join(root, 'scripts/build-main.js'), '--watch']);
  await waitForServer('http://localhost:5174');
  // give esbuild a moment to flush the first bundle
  await new Promise((r) => setTimeout(r, 800));
  const el = run(npx, ['electron', '.'], { env: { ...process.env, ONYX_DEV_SERVER: 'http://localhost:5174' } });
  el.on('exit', shutdown);
}

main().catch((err) => {
  console.error(err);
  shutdown();
});
