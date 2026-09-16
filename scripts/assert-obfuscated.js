// Fails the release build if dist/ isn't actually obfuscated, or if a source
// map slipped through. Run this after scripts/obfuscate.js, before packaging.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const targets = [path.join(root, 'dist/main'), path.join(root, 'dist/renderer/assets')];

// javascript-obfuscator's tells: hex identifiers it generates, and the
// base64 string-array decoder it injects when stringArray is on.
const HEX_IDENTIFIER = /\b_0x[0-9a-f]{4,}\b/;
const STRING_ARRAY_MARKER = /atob|fromCharCode/;

function jsFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return jsFiles(full);
      return entry.isFile() && entry.name.endsWith('.js') ? [full] : [];
    });
}

function anyMapFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return anyMapFiles(full);
      return entry.isFile() && entry.name.endsWith('.map') ? [full] : [];
    });
}

function main() {
  let failed = false;

  const maps = anyMapFiles(path.join(root, 'dist'));
  if (maps.length) {
    failed = true;
    console.error(`[assert-obfuscated] FAIL — ${maps.length} source map(s) in dist/:`);
    for (const m of maps) console.error('  ' + path.relative(root, m));
  }

  const allFiles = targets.flatMap(jsFiles);
  if (!allFiles.length) {
    console.error('[assert-obfuscated] FAIL — no built JS found; run the build first');
    process.exit(1);
  }

  for (const file of allFiles) {
    const code = fs.readFileSync(file, 'utf8');
    const looksObfuscated = HEX_IDENTIFIER.test(code) && STRING_ARRAY_MARKER.test(code);
    if (!looksObfuscated) {
      failed = true;
      console.error(`[assert-obfuscated] FAIL — ${path.relative(root, file)} does not look obfuscated`);
    }
  }

  if (failed) {
    console.error('[assert-obfuscated] one or more checks failed — do not package this build');
    process.exit(1);
  }
  console.log(`[assert-obfuscated] OK — ${allFiles.length} file(s) obfuscated, no source maps`);
}

main();
