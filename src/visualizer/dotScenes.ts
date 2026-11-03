/**
 * The pictures Mirage can turn into dots. The built-in ones are painted here
 * in code, so the repo carries no artwork it would need the rights to. Bright
 * areas and hard edges collect the most dots, so each scene is painted for that:
 * lit rims and glowing fog rather than detail.
 */

export interface DotScene {
  id: string;
  name: string;
}

/** Scenes that come from an image rather than being painted. */
export const COVER_SCENE = 'cover';
export const IMAGE_SCENE = 'image';

export const DOT_SCENES: DotScene[] = [
  { id: 'peaks', name: 'Peaks' },
  { id: 'tide', name: 'Tide' },
  { id: 'forest', name: 'Forest' },
  { id: 'cat', name: 'Moon Cat' },
  { id: COVER_SCENE, name: 'Song cover' },
  { id: IMAGE_SCENE, name: 'Your image' },
];

export const DEFAULT_DOT_SCENE = 'peaks';

export function nextDotScene(id: string, dir: number): string {
  const i = DOT_SCENES.findIndex((s) => s.id === id);
  const at = i < 0 ? 0 : i;
  return DOT_SCENES[(at + dir + DOT_SCENES.length) % DOT_SCENES.length].id;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Sums a few sine layers into a natural looking ridge line, 0..1. */
function ridge(x: number, seed: number, roughness: number): number {
  let total = 0;
  let amp = 1;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < 7; i++) {
    const phase = Math.sin(seed * (i + 1) * 12.9898) * 43758.5453;
    total += Math.sin(x * freq * 6.2831 + phase) * amp;
    norm += amp;
    amp *= roughness;
    freq *= 2.03;
  }
  return total / norm / 2 + 0.5;
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
}

function stars(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, seed: number): void {
  const rnd = seeded(seed);
  for (let i = 0; i < count; i++) {
    const v = 150 + rnd() * 105;
    ctx.fillStyle = `rgb(${v},${v},${Math.min(255, v + 20)})`;
    const r = rnd() < 0.08 ? 1.6 : 0.8;
    ctx.fillRect(rnd() * w, rnd() * h, r, r);
  }
}

function paintPeaks(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#05060f');
  sky.addColorStop(0.55, '#1c1838');
  sky.addColorStop(0.8, '#5a3a5c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  stars(ctx, w, h * 0.55, 260, 11);

  const moonX = w * 0.7;
  const moonY = h * 0.27;
  const moonR = h * 0.11;
  glow(ctx, moonX, moonY, moonR * 4.5, '#ffe2b8', 0.5);
  ctx.fillStyle = '#fff4dc';
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();

  const layers = [
    { base: 0.52, height: 0.22, rough: 0.46, top: '#e2cfe4', bottom: '#4a3d68', seed: 3.1 },
    { base: 0.64, height: 0.26, rough: 0.5, top: '#c0aad6', bottom: '#2a2546', seed: 7.7 },
    { base: 0.78, height: 0.26, rough: 0.52, top: '#8fa2cc', bottom: '#14162c', seed: 13.3 },
    { base: 0.93, height: 0.24, rough: 0.55, top: '#62909c', bottom: '#060a14', seed: 21.9 },
  ];
  for (const layer of layers) {
    const points: Array<[number, number]> = [];
    for (let x = 0; x <= w; x += 2) {
      points.push([x, h * (layer.base - ridge(x / w, layer.seed, layer.rough) * layer.height)]);
    }
    const fill = ctx.createLinearGradient(0, h * (layer.base - layer.height), 0, h * (layer.base + 0.04));
    fill.addColorStop(0, layer.top);
    fill.addColorStop(1, layer.bottom);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // A lit rim along the ridge, which is what makes it read in dots.
    ctx.strokeStyle = layer.top;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();

    // Mist pooled in front of the layer.
    const mist = ctx.createLinearGradient(0, h * (layer.base - 0.03), 0, h * (layer.base + 0.1));
    mist.addColorStop(0, 'rgba(210,190,220,0)');
    mist.addColorStop(0.5, 'rgba(210,190,220,0.13)');
    mist.addColorStop(1, 'rgba(210,190,220,0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, h * (layer.base - 0.03), w, h * 0.13);
  }
}

function paintTide(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const horizon = h * 0.56;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#03060f');
  sky.addColorStop(1, '#14304a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon);
  stars(ctx, w, horizon * 0.85, 320, 5);

  const moonX = w / 2;
  const moonY = horizon * 0.5;
  const moonR = h * 0.14;
  glow(ctx, moonX, moonY, moonR * 4, '#bfe0ff', 0.55);
  ctx.fillStyle = '#eef7ff';
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();
  const rnd = seeded(29);
  ctx.fillStyle = 'rgba(150,180,210,0.5)';
  for (let i = 0; i < 9; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * moonR * 0.75;
    ctx.beginPath();
    ctx.arc(moonX + Math.cos(a) * d, moonY + Math.sin(a) * d, moonR * (0.05 + rnd() * 0.12), 0, Math.PI * 2);
    ctx.fill();
  }

  const sea = ctx.createLinearGradient(0, horizon, 0, h);
  sea.addColorStop(0, '#0d2a44');
  sea.addColorStop(1, '#02060d');
  ctx.fillStyle = sea;
  ctx.fillRect(0, horizon, w, h - horizon);

  // The moon's path on the water: glints that widen toward the viewer.
  const waves = seeded(41);
  for (let y = horizon; y < h; y += 3) {
    const t = (y - horizon) / (h - horizon);
    const spread = moonR * (0.7 + t * 3.4);
    const count = 2 + Math.floor(t * 7);
    for (let i = 0; i < count; i++) {
      const offset = (waves() - 0.5) * 2;
      const x = moonX + offset * Math.abs(offset) * spread;
      const len = (6 + waves() * 34) * (0.5 + t * 1.6);
      const v = 255 * (1 - Math.abs(offset) * 0.7) * (0.95 - t * 0.5);
      ctx.fillStyle = `rgb(${v * 0.82},${v * 0.92},${v})`;
      ctx.fillRect(x - len / 2, y, len, 1.4 + t * 1.4);
    }
    // Faint swell lines across the whole sea.
    if (waves() < 0.3) {
      ctx.fillStyle = `rgba(90,140,180,${0.1 + waves() * 0.14})`;
      ctx.fillRect(waves() * w, y, 30 + waves() * 120 * (0.4 + t), 1);
    }
  }
  ctx.fillStyle = 'rgba(190,225,255,0.5)';
  ctx.fillRect(0, horizon - 0.5, w, 1.2);
}

function pine(ctx: CanvasRenderingContext2D, x: number, ground: number, height: number, color: string): void {
  const width = height * 0.34;
  const tiers = 6;
  ctx.fillStyle = color;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const top = ground - height + height * t * 0.82;
    const bottom = top + height * 0.3;
    const half = width * (0.22 + t * 0.78) * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + half, bottom);
    ctx.lineTo(x - half, bottom);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillRect(x - height * 0.015, ground - height * 0.1, height * 0.03, height * 0.1);
}

function paintForest(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#0d2428');
  sky.addColorStop(0.45, '#7fb39a');
  sky.addColorStop(0.72, '#e6e2b0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Light coming down through the canopy.
  const rays = seeded(17);
  const sunX = w * 0.62;
  for (let i = 0; i < 9; i++) {
    const spread = (rays() - 0.5) * w * 1.1;
    const half = 8 + rays() * 34;
    ctx.fillStyle = `rgba(255,250,210,${0.04 + rays() * 0.1})`;
    ctx.beginPath();
    ctx.moveTo(sunX - half * 0.3, 0);
    ctx.lineTo(sunX + half * 0.3, 0);
    ctx.lineTo(sunX + spread + half, h);
    ctx.lineTo(sunX + spread - half, h);
    ctx.closePath();
    ctx.fill();
  }

  const layers = [
    { ground: 0.68, size: 0.2, gap: 0.035, color: '#8fb49a', seed: 2 },
    { ground: 0.76, size: 0.3, gap: 0.05, color: '#54806f', seed: 3 },
    { ground: 0.87, size: 0.46, gap: 0.075, color: '#234a43', seed: 5 },
    { ground: 1.0, size: 0.72, gap: 0.13, color: '#081a1a', seed: 7 },
  ];
  for (const layer of layers) {
    const rnd = seeded(layer.seed * 101);
    ctx.fillStyle = layer.color;
    ctx.fillRect(0, h * layer.ground, w, h * (1.05 - layer.ground));
    for (let x = -0.05; x < 1.05; x += layer.gap * (0.6 + rnd() * 0.9)) {
      pine(ctx, x * w, h * layer.ground + 2, h * layer.size * (0.7 + rnd() * 0.5), layer.color);
    }
    const fog = ctx.createLinearGradient(0, h * (layer.ground - 0.05), 0, h * (layer.ground + 0.03));
    fog.addColorStop(0, 'rgba(235,235,200,0)');
    fog.addColorStop(1, 'rgba(235,235,200,0.2)');
    ctx.fillStyle = fog;
    ctx.fillRect(0, h * (layer.ground - 0.05), w, h * 0.08);
  }
}

function paintCat(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#0a0620');
  sky.addColorStop(1, '#3a1d55');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  stars(ctx, w, h * 0.8, 300, 77);

  const cx = w / 2;
  const moonY = h * 0.46;
  const moonR = h * 0.36;
  glow(ctx, cx, moonY, moonR * 1.6, '#ffb070', 0.3);
  const moon = ctx.createRadialGradient(cx - moonR * 0.25, moonY - moonR * 0.25, moonR * 0.1, cx, moonY, moonR);
  moon.addColorStop(0, '#f2d6a2');
  moon.addColorStop(1, '#c58a58');
  ctx.fillStyle = moon;
  ctx.beginPath();
  ctx.arc(cx, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();

  // Rolling hill.
  const hillY = h * 0.8;
  ctx.fillStyle = '#030208';
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) {
    ctx.lineTo(x, hillY + Math.sin((x / w) * 3.1 + 2.7) * h * 0.05 + h * 0.02);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // The cat, sitting with its back to us, in plain curves.
  const s = h * 0.0044;
  const baseY = hillY + h * 0.02;
  ctx.fillStyle = '#030208';
  ctx.beginPath();
  ctx.moveTo(cx - 34 * s, baseY);
  ctx.bezierCurveTo(cx - 44 * s, baseY - 46 * s, cx - 24 * s, baseY - 74 * s, cx - 19 * s, baseY - 84 * s);
  ctx.lineTo(cx + 19 * s, baseY - 84 * s);
  ctx.bezierCurveTo(cx + 24 * s, baseY - 74 * s, cx + 44 * s, baseY - 46 * s, cx + 34 * s, baseY);
  ctx.closePath();
  ctx.fill();

  const headY = baseY - 96 * s;
  ctx.beginPath();
  ctx.ellipse(cx, headY, 25 * s, 21 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + dir * 24 * s, headY - 4 * s);
    ctx.lineTo(cx + dir * 22 * s, headY - 34 * s);
    ctx.lineTo(cx + dir * 6 * s, headY - 18 * s);
    ctx.closePath();
    ctx.fill();
  }

  // Tail curling along the hill.
  ctx.strokeStyle = '#030208';
  ctx.lineWidth = 9 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + 28 * s, baseY - 4 * s);
  ctx.bezierCurveTo(cx + 66 * s, baseY + 2 * s, cx + 78 * s, baseY - 24 * s, cx + 60 * s, baseY - 40 * s);
  ctx.stroke();

  // Fireflies, for something small to catch the treble.
  const flies = seeded(53);
  for (let i = 0; i < 26; i++) {
    glow(ctx, flies() * w, hillY - flies() * h * 0.16 + h * 0.08, 7, '#fff2a0', 0.85);
  }
}

/** Paints a built-in scene into a canvas of any size. */
export function paintDotScene(id: string, ctx: CanvasRenderingContext2D, w: number, h: number): void {
  if (id === 'tide') paintTide(ctx, w, h);
  else if (id === 'forest') paintForest(ctx, w, h);
  else if (id === 'cat') paintCat(ctx, w, h);
  else paintPeaks(ctx, w, h);
}
