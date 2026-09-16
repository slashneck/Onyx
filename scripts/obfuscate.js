// Obfuscates the built output in place, after build:main / build:renderer and
// before packaging. Two profiles: main is small and not perf-sensitive, so it
// gets the full treatment; the renderer runs a canvas rAF loop every frame, so
// heavy control-flow flattening there would show up as dropped frames — it
// gets identifier/string protection without the expensive transforms.
const fs = require('node:fs');
const path = require('node:path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const root = path.resolve(__dirname, '..');

const MAIN_OPTIONS = {
  compact: true,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.75,
  deadCodeInjection: true,
  deadCodeInjectionThreshold: 0.3,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  selfDefending: true,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.85,
  splitStrings: true,
  splitStringsChunkLength: 8,
  numbersToExpressions: true,
  simplify: true,
  disableConsoleOutput: false,
};

const RENDERER_OPTIONS = {
  compact: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false,
  selfDefending: false,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.75,
  splitStrings: true,
  splitStringsChunkLength: 10,
  simplify: true,
  disableConsoleOutput: false,
};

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

function obfuscateFile(file, options) {
  const code = fs.readFileSync(file, 'utf8');
  const result = JavaScriptObfuscator.obfuscate(code, options).getObfuscatedCode();
  fs.writeFileSync(file, result);
  console.log('[obfuscate]', path.relative(root, file));
}

function stripMaps(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) stripMaps(full);
    else if (entry.name.endsWith('.map')) {
      fs.unlinkSync(full);
      console.log('[obfuscate] removed source map', path.relative(root, full));
    }
  }
}

function run() {
  const mainFiles = jsFiles(path.join(root, 'dist/main'));
  const rendererFiles = jsFiles(path.join(root, 'dist/renderer/assets'));

  if (!mainFiles.length && !rendererFiles.length) {
    console.error('[obfuscate] nothing found in dist/ — run the build first');
    process.exit(1);
  }

  for (const file of mainFiles) obfuscateFile(file, MAIN_OPTIONS);
  for (const file of rendererFiles) obfuscateFile(file, RENDERER_OPTIONS);

  // A release build never ships maps regardless of how dist was produced.
  stripMaps(path.join(root, 'dist'));
}

run();
