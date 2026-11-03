import type { AudioFrame } from '../../audio/types';
import { approach, clamp, clamp01 } from '../draw';
import { COVER_SCENE, DEFAULT_DOT_SCENE, IMAGE_SCENE, paintDotScene } from '../dotScenes';
import { BandTexture, createProgram, DOT_FRAGMENT, RIPPLE_GLSL, RIPPLE_SLOTS, Ripples } from '../gl';
import type { Surface, Visualizer, VisualizerOptions } from '../types';

const MIN_DOTS = 70000;
const MAX_DOTS = 240000;
const DOTS_PER_PIXEL = 0.14;
/** Six floats per dot: x, y, r, g, b, luminance. */
const FLOATS_PER_DOT = 6;
const MORPH_SEC = 1.5;
/** Repainting on every step of a window drag would be wasteful and ugly. */
const RESIZE_SETTLE_SEC = 0.35;
/** Read at most this many pixels from a source image. */
const SAMPLE_LONG_SIDE = 760;
/** An image scene is shown whole, at this share of the stage height. */
const IMAGE_FILL = 0.86;
/** Seconds of slow frames before dropping dots, and how far each drop goes. */
const SLOW_FRAME_SEC = 1 / 34;
const SLOW_PATIENCE_SEC = 2.5;
const QUALITY_STEP = 0.72;
const MIN_QUALITY = 0.2;

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aFromPos;
layout(location = 1) in vec4 aFromCol;
layout(location = 2) in vec2 aToPos;
layout(location = 3) in vec4 aToCol;
layout(location = 4) in vec2 aSeed;
uniform sampler2D uBands;
uniform float uMorph, uTime, uFlow, uKick, uMid, uTreble, uEnergy, uAlive;
uniform float uAspect, uPointSize, uGain, uColorMix;
out vec3 vColor;
out float vAlpha;
const float TAU = 6.2831853;
${RIPPLE_GLSL}
void main() {
  float s = aSeed.x;
  float s2 = aSeed.y;

  // Moving between pictures: each dot leaves at its own moment and swings out.
  float m = smoothstep(0.0, 1.0, clamp(uMorph * 1.7 - s * 0.7, 0.0, 1.0));
  vec2 home = mix(aFromPos, aToPos, m);
  vec4 col = mix(aFromCol, aToCol, m);
  home += vec2(cos(s * TAU), sin(s * TAU)) * sin(m * 3.14159) * 0.16 * s2;

  float lum = col.a;
  vec2 p = home * vec2(uAspect, 1.0);

  // Left to right across the picture runs low to high frequency, so what lifts
  // and lights up is really what the track is doing at that pitch.
  float band = texture(uBands, vec2(clamp(home.x * 0.5 + 0.5, 0.0, 1.0), 0.5)).r;
  float lift = band * band;
  vec2 offset = vec2(0.0, lift * (0.02 + 0.06 * lum) * uAlive);

  // Kicks swell up from the bottom edge.
  float fromFloor = length(p - vec2(0.0, -1.15));
  offset.y += uKick * 0.05 * (0.35 + lum) * exp(-fromFloor * 0.9) * uAlive;

  float shell = rippleShell(p);
  vec2 away = normalize(p + vec2(0.0001));
  offset += vec2(away.x / uAspect, away.y) * shell * 0.05;

  // Always drifting a little, and more through the mids.
  float phase = s * TAU;
  offset += vec2(
    sin(phase + uFlow * 1.3 + p.y * 4.0),
    cos(phase * 1.7 + uFlow * 1.1 + p.x * 3.0)
  ) * (0.0016 + uMid * 0.011 * uAlive) * (0.4 + s2);

  // A share of the dots come loose and rise as smoke.
  bool smoke = s2 < 0.12;
  float alpha = 1.0;
  if (smoke) {
    float life = fract(s * 53.0 + uFlow * (0.05 + s2 * 0.45));
    offset.y += (0.1 + 0.34 * uEnergy) * life;
    offset.x += sin(life * 7.0 + s * 50.0 + uTime * 0.25) * 0.045 * life;
    alpha = sin(life * 3.14159) * 0.55;
  }

  float twinkle = pow(max(0.0, sin(uTime * (2.0 + s * 5.0) + phase * 9.0)), 24.0) * uTreble * 1.5;

  // How many dots land somewhere already shows how bright it is, so each dot
  // only needs the hue. Scaling it up keeps dim areas from turning to grey mud.
  vec3 hue = col.rgb / max(max(col.r, max(col.g, col.b)), 0.04);
  float bright = (0.45 + 0.55 * lum) * (0.62 + band * 0.42 + uKick * 0.08 + shell * 0.7) + twinkle;

  vColor = mix(vec3(0.5 + 0.5 * lum), hue, uColorMix) * bright;
  vAlpha = alpha * uGain;
  gl_Position = vec4(home + offset, 0.0, 1.0);
  gl_PointSize = uPointSize * (0.85 + lum * 0.35) * (1.0 + lift * 0.5 + shell * 0.4) * (smoke ? 1.25 : 1.0);
}`;

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Turns pixels into dot positions. Brightness and edges both pull dots in, and
 * levels are stretched first, so a dark cover still comes out readable.
 */
function sampleDots(
  image: ImageData,
  out: Float32Array,
  count: number,
  scaleX: number,
  scaleY: number,
): void {
  const { width: w, height: h, data } = image;
  const total = w * h;
  const luminance = new Float32Array(total);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < total; i++) {
    const a = data[i * 4 + 3] / 255;
    const l = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) * a;
    luminance[i] = l;
    histogram[Math.min(255, Math.round(l))]++;
  }

  let low = 0;
  let high = 255;
  for (let v = 0, seen = 0; v < 256; v++) {
    seen += histogram[v];
    if (seen >= total * 0.02) {
      low = v;
      break;
    }
  }
  for (let v = 255, seen = 0; v >= 0; v--) {
    seen += histogram[v];
    if (seen >= total * 0.01) {
      high = v;
      break;
    }
  }
  const range = Math.max(24, high - low);

  for (let i = 0; i < total; i++) luminance[i] = clamp01((luminance[i] - low) / range);

  const cumulative = new Float64Array(total);
  let sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const l = luminance[i];
      const right = x + 1 < w ? luminance[i + 1] : l;
      const down = y + 1 < h ? luminance[i + w] : l;
      const edge = Math.min(1, Math.abs(right - l) + Math.abs(down - l));
      sum += Math.pow(l, 1.3) * 0.85 + edge * 2 + 0.004;
      cumulative[i] = sum;
    }
  }

  const rnd = seededRandom(total + count);
  for (let d = 0; d < count; d++) {
    const target = rnd() * sum;
    let lo = 0;
    let hi = total - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const x = lo % w;
    const y = Math.floor(lo / w);
    const o = d * FLOATS_PER_DOT;
    out[o] = (((x + rnd()) / w) * 2 - 1) * scaleX;
    out[o + 1] = (1 - ((y + rnd()) / h) * 2) * scaleY;
    out[o + 2] = data[lo * 4] / 255;
    out[o + 3] = data[lo * 4 + 1] / 255;
    out[o + 4] = data[lo * 4 + 2] / 255;
    out[o + 5] = luminance[lo];
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Without this the pixels can't be read back from a canvas.
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not load image'));
    img.src = url;
  });
}

/**
 * Pictures made of dots and smoke. Each dot's position is worked out on the GPU
 * from where it belongs plus what the music is doing, so it costs the same at
 * 200,000 dots as a canvas mode does at a few hundred, and every dot always
 * returns home when the music goes quiet.
 */
export function createDots(): Visualizer {
  let gl: WebGL2RenderingContext | null = null;
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let seedBuffer: WebGLBuffer | null = null;
  let buffers: [WebGLBuffer | null, WebGLBuffer | null] = [null, null];
  let target = 0;
  let bands: BandTexture | null = null;
  const ripples = new Ripples();
  let uniforms: Record<string, WebGLUniformLocation | null> = {};

  let dotCount = 0;
  let quality = 1;
  let slowFor = 0;
  let ready = false;
  let morph = 1;
  let flow = 0;
  let alive = 0;
  let colorMix = 1;

  let scene = DEFAULT_DOT_SCENE;
  let artwork: string | null = null;
  let userImage: string | null = null;
  let wantColor = true;
  let builtKey = '';
  let buildToken = 0;
  /** The stage shape painted scenes are built for, and how long a new one has held. */
  let sceneAspect = 0;
  let seenAspect = 0;
  let settledFor = 0;

  function sceneKey(): string {
    if (scene === COVER_SCENE && artwork) return `cover:${artwork}`;
    if (scene === IMAGE_SCENE && userImage) return `image:${userImage}`;
    // Painted scenes fill the stage, so a new shape means a new painting.
    const painted = scene === COVER_SCENE || scene === IMAGE_SCENE ? DEFAULT_DOT_SCENE : scene;
    return `paint:${painted}:${sceneAspect.toFixed(2)}`;
  }

  function bindDirection(): void {
    if (!gl || !vao) return;
    gl.bindVertexArray(vao);
    const stride = FLOATS_PER_DOT * 4;
    const attach = (buffer: WebGLBuffer | null, posLoc: number, colLoc: number) => {
      if (!gl) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(colLoc);
      gl.vertexAttribPointer(colLoc, 4, gl.FLOAT, false, stride, 8);
    };
    attach(buffers[1 - target], 0, 1);
    attach(buffers[target], 2, 3);
    gl.bindVertexArray(null);
  }

  async function build(key: string, aspect: number): Promise<void> {
    const token = ++buildToken;
    const canvas = document.createElement('canvas');
    let scaleX = 1;
    let scaleY = 1;

    if (key.startsWith('paint:')) {
      const id = key.split(':')[1];
      canvas.width = Math.round(aspect >= 1 ? SAMPLE_LONG_SIDE : SAMPLE_LONG_SIDE * aspect);
      canvas.height = Math.round(aspect >= 1 ? SAMPLE_LONG_SIDE / aspect : SAMPLE_LONG_SIDE);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      paintDotScene(id, ctx, canvas.width, canvas.height);
    } else {
      let img: HTMLImageElement;
      try {
        img = await loadImage(key.slice(key.indexOf(':') + 1));
      } catch {
        // A missing image shouldn't leave the mode blank.
        if (token === buildToken) builtKey = key;
        return;
      }
      if (token !== buildToken) return;
      const scale = Math.min(1, SAMPLE_LONG_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      // Shown whole and centred, leaving the rest of the stage dark.
      const imageAspect = canvas.width / canvas.height;
      scaleY = IMAGE_FILL;
      scaleX = (IMAGE_FILL * imageAspect) / aspect;
      if (scaleX > IMAGE_FILL) {
        scaleY *= IMAGE_FILL / scaleX;
        scaleX = IMAGE_FILL;
      }
    }

    const ctx = canvas.getContext('2d');
    if (!ctx || !gl) return;
    const out = new Float32Array(dotCount * FLOATS_PER_DOT);
    sampleDots(ctx.getImageData(0, 0, canvas.width, canvas.height), out, dotCount, scaleX, scaleY);
    if (token !== buildToken || !gl) return;

    target = 1 - target;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[target]);
    gl.bufferData(gl.ARRAY_BUFFER, out, gl.DYNAMIC_DRAW);
    if (!ready) {
      // Nothing to come from yet, so both ends start on this picture.
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[1 - target]);
      gl.bufferData(gl.ARRAY_BUFFER, out, gl.DYNAMIC_DRAW);
      ready = true;
      morph = 1;
    } else {
      morph = 0;
    }
    bindDirection();
    builtKey = key;
  }

  return {
    id: 'dots',
    name: 'Mirage',
    blurb: 'A picture made of dots and smoke that moves with the music',
    supportsColor: true,

    configure(options: VisualizerOptions) {
      scene = options.dotScene;
      artwork = options.artwork;
      userImage = options.dotImage;
      wantColor = options.dotColor;
    },

    init(surface: Surface) {
      gl = surface.gl;
      if (!gl) return;
      program = createProgram(gl, VERTEX, DOT_FRAGMENT);
      const names = [
        'uBands', 'uMorph', 'uTime', 'uFlow', 'uKick', 'uMid', 'uTreble', 'uEnergy',
        'uAlive', 'uAspect', 'uPointSize', 'uGain', 'uColorMix', 'uRipples',
      ];
      uniforms = {};
      for (const name of names) uniforms[name] = gl.getUniformLocation(program, name);

      bands = new BandTexture(gl, 3);
      vao = gl.createVertexArray();
      buffers = [gl.createBuffer(), gl.createBuffer()];
      seedBuffer = gl.createBuffer();

      const area = surface.width * surface.height;
      dotCount = Math.round(clamp(area * DOTS_PER_PIXEL, MIN_DOTS, MAX_DOTS));
      const seeds = new Float32Array(dotCount * 2);
      const rnd = seededRandom(1337);
      for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, seedBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      ready = false;
      builtKey = '';
      sceneAspect = 0;
      quality = 1;
      slowFor = 0;
      colorMix = wantColor ? 1 : 0;
    },

    // draw() notices the new shape and rebuilds once it has settled.
    resize() {},

    draw(surface: Surface, frame: AudioFrame) {
      if (!gl || !program || !bands) return;
      const { width, height, dpr } = surface;
      const aspect = width / Math.max(1, height);
      if (aspect !== seenAspect) {
        seenAspect = aspect;
        settledFor = 0;
      } else {
        settledFor += frame.dt;
      }
      if (!sceneAspect || settledFor > RESIZE_SETTLE_SEC) sceneAspect = aspect;

      const key = sceneKey();
      if (key !== builtKey) {
        builtKey = key;
        void build(key, aspect);
      }

      if (frame.dt > SLOW_FRAME_SEC) slowFor += frame.dt;
      else slowFor = Math.max(0, slowFor - frame.dt);
      if (slowFor > SLOW_PATIENCE_SEC && quality > MIN_QUALITY) {
        quality = Math.max(MIN_QUALITY, quality * QUALITY_STEP);
        slowFor = 0;
      }

      gl.viewport(0, 0, Math.round(width * dpr), Math.round(height * dpr));
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!ready) return;

      morph = Math.min(1, morph + frame.dt / MORPH_SEC);
      alive = approach(alive, frame.silent ? 0 : 1, frame.silent ? 0.8 : 0.3, frame.dt);
      flow += frame.dt * (0.12 + frame.energy * 0.5 + frame.kick * 0.3);
      colorMix = approach(colorMix, wantColor ? 1 : 0, 0.25, frame.dt);
      ripples.update(frame, 0.45);
      bands.update(frame.live);

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.enable(gl.BLEND);
      // Mostly additive, so dense areas glow, without washing colours to white.
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const drawn = Math.round(dotCount * quality);
      const pointSize = clamp(Math.sqrt((width * height) / dotCount) * 0.8, 1.05, 2.6) * dpr;

      gl.uniform1i(uniforms.uBands, 0);
      gl.uniform1f(uniforms.uMorph, morph);
      gl.uniform1f(uniforms.uTime, frame.time);
      gl.uniform1f(uniforms.uFlow, flow);
      gl.uniform1f(uniforms.uKick, frame.kick);
      gl.uniform1f(uniforms.uMid, frame.mid);
      gl.uniform1f(uniforms.uTreble, frame.treble);
      gl.uniform1f(uniforms.uEnergy, frame.energy);
      gl.uniform1f(uniforms.uAlive, alive);
      gl.uniform1f(uniforms.uAspect, aspect);
      gl.uniform1f(uniforms.uPointSize, pointSize);
      gl.uniform1f(uniforms.uGain, 0.8 / Math.sqrt(quality));
      gl.uniform1f(uniforms.uColorMix, colorMix);
      gl.uniform2fv(uniforms.uRipples, ripples.data.subarray(0, RIPPLE_SLOTS * 2));
      gl.drawArrays(gl.POINTS, 0, drawn);
      gl.bindVertexArray(null);
    },

    dispose() {
      buildToken++;
      if (!gl) return;
      bands?.dispose();
      if (program) gl.deleteProgram(program);
      if (vao) gl.deleteVertexArray(vao);
      for (const b of [...buffers, seedBuffer]) if (b) gl.deleteBuffer(b);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl = null;
      program = null;
    },
  };
}
