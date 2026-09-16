// Renders the project banner and the installer artwork from the app's own
// design tokens, so branding stays in one place instead of being hand-edited
// in an image editor and drifting.
//
// Run with ONYX_AUTOMATION pointed at this file.
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');

const root = path.resolve(__dirname, '..', '..');
const DOCS = path.join(root, 'docs');
const BUILD = path.join(root, 'build');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FONT = `'Segoe UI Variable Display', 'Segoe UI', system-ui, -apple-system, sans-serif`;

/** The ring-and-dot mark, same geometry as the app icon. */
function markSvg(size, stroke) {
  const r = size / 2;
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 100 100" fill="none">
      <circle cx="50" cy="50" r="${42 - stroke / 2}" stroke="#fff" stroke-width="${stroke}" />
      <circle cx="50" cy="50" r="14" fill="#fff" />
    </svg>`.replace(/\s+/g, ' ');
}

/**
 * Lays the design out at its intended size and scales it into the window.
 * A BrowserWindow can't exceed the display, so a 2560-wide banner would
 * otherwise come back cropped.
 */
function page(bodyHtml, width, height, designWidth = width, designHeight = height) {
  const scale = width / designWidth;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:${width}px;height:${height}px;overflow:hidden;background:#000}
    #stage{position:absolute;top:0;left:0;width:${designWidth}px;height:${designHeight}px;
      transform:scale(${scale});transform-origin:top left}
    body{font-family:${FONT};-webkit-font-smoothing:antialiased;position:relative}
    .grid{position:absolute;inset:0;background-image:
      linear-gradient(rgba(255,255,255,.016) 1px,transparent 1px),
      linear-gradient(90deg,rgba(255,255,255,.016) 1px,transparent 1px);
      background-size:64px 64px}
    .glow{position:absolute;inset:0;background:radial-gradient(120% 95% at 50% 45%,rgba(255,255,255,.07) 0%,rgba(0,0,0,0) 62%)}
    .vig{position:absolute;inset:0;background:radial-gradient(115% 105% at 50% 50%,rgba(0,0,0,0) 40%,rgba(0,0,0,.9) 100%)}
  </style></head><body><div id="stage">${bodyHtml}</div></body></html>`;
}

/** Design size, rendered down to BANNER_OUT_W so it fits on any display. */
const BANNER_W = 2560;
const BANNER_H = 840;
const BANNER_OUT_W = 1800;
const BANNER_OUT_H = Math.round((BANNER_H / BANNER_W) * BANNER_OUT_W);

const bannerHtml = page(
  `
  <div class="grid"></div><div class="glow"></div><div class="vig"></div>
  <div style="position:absolute;left:470px;top:50%;transform:translateY(-50%);opacity:.97">
    ${markSvg(320, 7)}
  </div>
  <div style="position:absolute;left:1000px;top:50%;transform:translateY(-50%)">
    <div style="font-size:196px;font-weight:600;letter-spacing:.14em;color:#fff;line-height:1">ONYX</div>
    <div style="font-size:60px;color:#9a9a9e;margin-top:26px;letter-spacing:.01em">Local music, made visible.</div>
    <div style="display:flex;gap:22px;margin-top:52px">
      ${['8 visualizers', 'No accounts', 'Free and open source']
        .map(
          (t) =>
            `<span style="border:2px solid rgba(255,255,255,.16);border-radius:999px;padding:16px 34px;font-size:34px;color:#c8c8cc">${t}</span>`,
        )
        .join('')}
    </div>
  </div>`,
  BANNER_OUT_W,
  BANNER_OUT_H,
  BANNER_W,
  BANNER_H,
);

/** NSIS welcome/finish panel. */
const SIDEBAR_W = 164;
const SIDEBAR_H = 314;
const sidebarHtml = page(
  `
  <div class="glow"></div><div class="vig"></div>
  <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px">
    ${markSvg(76, 8)}
    <div style="font-size:19px;font-weight:600;letter-spacing:.34em;color:#fff;text-indent:.34em">ONYX</div>
    <div style="font-size:10px;color:#6e6e73;letter-spacing:.16em;text-align:center;line-height:1.7;padding:0 18px">
      LOCAL MUSIC<br>MADE VISIBLE
    </div>
  </div>`,
  SIDEBAR_W,
  SIDEBAR_H,
);

/** NSIS inner-page header strip. */
const HEADER_W = 150;
const HEADER_H = 57;
const headerHtml = page(
  `
  <div style="position:absolute;inset:0;display:flex;align-items:center;gap:11px;padding-left:16px;background:#000">
    ${markSvg(26, 9)}
    <div style="font-size:13px;font-weight:600;letter-spacing:.3em;color:#fff">ONYX</div>
  </div>`,
  HEADER_W,
  HEADER_H,
);

/** 24-bit uncompressed BMP from RGBA pixels. NSIS will not take a PNG. */
function rgbaToBmp(rgba, width, height) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixelBytes = rowSize * height;
  const buf = Buffer.alloc(54 + pixelBytes);

  buf.write('BM', 0);
  buf.writeUInt32LE(54 + pixelBytes, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(pixelBytes, 34);

  for (let y = 0; y < height; y++) {
    // BMP rows run bottom-up.
    const srcY = height - 1 - y;
    let off = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      const i = (srcY * width + x) * 4;
      buf[off++] = rgba[i + 2];
      buf[off++] = rgba[i + 1];
      buf[off++] = rgba[i];
    }
  }
  return buf;
}

async function render(html, width, height) {
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    frame: false,
    backgroundColor: '#000000',
    useContentSize: true,
    webPreferences: { offscreen: false },
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await sleep(600);
  const image = await win.webContents.capturePage();
  const pngBuffer = image.toPNG();
  const bitmap = image.getBitmap(); // BGRA
  const size = image.getSize();
  win.destroy();

  // getBitmap is BGRA; normalise to RGBA for the BMP writer.
  const rgba = Buffer.alloc(bitmap.length);
  for (let i = 0; i < bitmap.length; i += 4) {
    rgba[i] = bitmap[i + 2];
    rgba[i + 1] = bitmap[i + 1];
    rgba[i + 2] = bitmap[i];
    rgba[i + 3] = bitmap[i + 3];
  }
  return { pngBuffer, rgba, width: size.width, height: size.height };
}

module.exports = async function run({ app }) {
  fs.mkdirSync(DOCS, { recursive: true });
  fs.mkdirSync(BUILD, { recursive: true });

  const banner = await render(bannerHtml, BANNER_OUT_W, BANNER_OUT_H);
  fs.writeFileSync(path.join(DOCS, 'banner.png'), banner.pngBuffer);
  console.log(`[brand] docs/banner.png ${banner.width}x${banner.height}`);

  const sidebar = await render(sidebarHtml, SIDEBAR_W, SIDEBAR_H);
  fs.writeFileSync(
    path.join(BUILD, 'installer-sidebar.bmp'),
    rgbaToBmp(sidebar.rgba, sidebar.width, sidebar.height),
  );
  console.log(`[brand] build/installer-sidebar.bmp ${sidebar.width}x${sidebar.height}`);

  const header = await render(headerHtml, HEADER_W, HEADER_H);
  fs.writeFileSync(path.join(BUILD, 'installer-header.bmp'), rgbaToBmp(header.rgba, header.width, header.height));
  console.log(`[brand] build/installer-header.bmp ${header.width}x${header.height}`);

  app.exit(0);
};
