import type { AudioFrame } from '../audio/types';
import { BANDS } from '../audio/types';

/** Shared WebGL plumbing for the modes that draw far more dots than canvas can. */

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('could not create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`shader failed to compile: ${log}`);
  }
  return shader;
}

export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('could not create program');
  const vs = compile(gl, gl.VERTEX_SHADER, vertex);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragment);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`program failed to link: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

/**
 * The soft round dot both modes draw. Its low alpha keeps blending close to
 * additive, so a dim dot never punches a dark hole in a bright area.
 */
export const DOT_FRAGMENT = `#version 300 es
precision mediump float;
in vec3 vColor;
in float vAlpha;
out vec4 outColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.25, r) * vAlpha;
  outColor = vec4(vColor * a, a * 0.2);
}`;

/**
 * `frame.live` as a one-pixel-high texture, so a vertex can read its own band.
 * Blurred across pitch first: a single loud note would otherwise light a hard
 * vertical stripe through the whole picture.
 */
export class BandTexture {
  private readonly texture: WebGLTexture | null;
  private readonly data = new Uint8Array(BANDS);
  private readonly soft = new Float32Array(BANDS);
  private readonly temp = new Float32Array(BANDS);

  constructor(
    private readonly gl: WebGL2RenderingContext,
    /** Blur radius, in bands. */
    private readonly spread: number,
  ) {
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, BANDS, 1, 0, gl.RED, gl.UNSIGNED_BYTE, this.data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  update(live: Float32Array): void {
    const { gl, data, soft, temp, spread } = this;
    soft.set(live);
    for (let pass = 0; pass < 2; pass++) {
      temp.set(soft);
      for (let i = 0; i < BANDS; i++) {
        let sum = 0;
        for (let j = -spread; j <= spread; j++) sum += temp[Math.min(BANDS - 1, Math.max(0, i + j))];
        soft[i] = sum / (spread * 2 + 1);
      }
    }
    for (let i = 0; i < BANDS; i++) data[i] = Math.round(Math.min(1, Math.max(0, soft[i])) * 255);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BANDS, 1, gl.RED, gl.UNSIGNED_BYTE, data);
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
  }
}

export const RIPPLE_SLOTS = 4;
const RIPPLE_LIFE_SEC = 1.6;

/**
 * Rings of movement sent out by beats. Only beats that stand out from the recent
 * ones start one, so a steady kick doesn't keep the whole picture shaking.
 */
export class Ripples {
  /** vec2 per slot: age in seconds, strength. */
  readonly data = new Float32Array(RIPPLE_SLOTS * 2);
  private next = 0;

  update(frame: AudioFrame, minStrength: number): void {
    for (let i = 0; i < RIPPLE_SLOTS; i++) {
      if (this.data[i * 2 + 1] <= 0) continue;
      this.data[i * 2] += frame.dt;
      if (this.data[i * 2] > RIPPLE_LIFE_SEC) this.data[i * 2 + 1] = 0;
    }
    if (frame.beatHit && frame.beatStrength >= minStrength) {
      this.data[this.next * 2] = 0;
      this.data[this.next * 2 + 1] = frame.beatStrength;
      this.next = (this.next + 1) % RIPPLE_SLOTS;
    }
  }
}

/** GLSL for the same rings: returns how much of the shell this point sits in. */
export const RIPPLE_GLSL = `
uniform vec2 uRipples[${RIPPLE_SLOTS}];
float rippleShell(vec2 p) {
  float total = 0.0;
  float r = length(p);
  for (int i = 0; i < ${RIPPLE_SLOTS}; i++) {
    float strength = uRipples[i].y;
    if (strength <= 0.0) continue;
    float age = uRipples[i].x;
    float fade = 1.0 - clamp(age / ${RIPPLE_LIFE_SEC.toFixed(2)}, 0.0, 1.0);
    float d = (r - age * 1.25) * 5.0;
    total += exp(-d * d) * strength * fade;
  }
  return total;
}`;
