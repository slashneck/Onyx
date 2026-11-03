import type { AudioFrame } from '../../audio/types';
import { approach, clamp } from '../draw';
import { BandTexture, createProgram, DOT_FRAGMENT, RIPPLE_GLSL, RIPPLE_SLOTS, Ripples } from '../gl';
import type { Surface, Visualizer } from '../types';

const PARTICLES = 30000;

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aSeed;
uniform sampler2D uBands;
uniform float uFlow, uTime, uKick, uMid, uTreble, uEnergy, uAlive, uSpark;
uniform float uAspect, uPointSize;
out vec3 vColor;
out float vAlpha;
const float TAU = 6.2831853;
${RIPPLE_GLSL}
void main() {
  float layer = aSeed.z * aSeed.z;
  float angle = aSeed.w * TAU;

  // Dust carried along a slow current, wrapping at the edges. uFlow only moves
  // as fast as the music, which is what makes the whole field feel driven.
  vec2 drift = vec2(cos(angle), sin(angle)) * uFlow * (0.04 + layer * 0.1);
  vec2 p = mod(aSeed.xy * 2.4 + drift, 2.4) - 1.2;
  p += vec2(
    sin(p.y * 3.1 + uFlow * 0.7 + aSeed.w * 6.0),
    cos(p.x * 2.7 - uFlow * 0.5 + aSeed.w * 4.0)
  ) * (0.035 + uMid * 0.05) * (0.4 + layer);

  // Kicks breathe the field outward. It's a displacement, so it always returns.
  float dist = length(p * vec2(uAspect, 1.0));
  vec2 away = normalize(p + vec2(0.0001));
  p += away * uKick * (0.015 + layer * 0.05) * exp(-dist * 0.7) * uAlive;

  float shell = rippleShell(p * vec2(uAspect, 1.0));
  p += away * shell * 0.02;

  float band = texture(uBands, vec2(clamp(p.x * 0.5 + 0.5, 0.0, 1.0), 0.5)).r;

  // Most of the light comes from what's actually sounding at this pitch, so the
  // field stays dim and calm until something in the track earns the brightness.
  float light = 0.1 + layer * 0.14 + band * band * (0.28 + layer * 0.34) * uAlive + shell * 0.4;
  light *= 0.72 + uEnergy * 0.28;

  // A rare few catch the strongest beats and flare.
  float size = 0.75 + layer * layer * 2.4;
  if (aSeed.w < 0.008) {
    light += uSpark * 1.6;
    size += uSpark * 3.0;
  }
  light += pow(max(0.0, sin(uTime * (1.5 + aSeed.z * 4.0) + angle * 7.0)), 30.0) * uTreble * 0.9;

  vColor = vec3(light);
  vAlpha = 0.55 + layer * 0.3;
  gl_Position = vec4(p, 0.0, 1.0);
  gl_PointSize = uPointSize * size;
}`;

/**
 * Dust drifting in the dark. The first version fired explosions from the centre
 * on every beat and sat at its particle limit on any normal song. This one has
 * nothing to fill up: the same dots are always there, and the music decides how
 * fast they move and which of them are lit.
 */
export function createParticles(): Visualizer {
  let gl: WebGL2RenderingContext | null = null;
  let program: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let buffer: WebGLBuffer | null = null;
  let bands: BandTexture | null = null;
  const ripples = new Ripples();
  let uniforms: Record<string, WebGLUniformLocation | null> = {};
  let flow = 0;
  let alive = 0;
  let spark = 0;

  return {
    id: 'particles',
    name: 'Particles',
    blurb: 'A field of drifting dust that the music moves',

    init(surface: Surface) {
      gl = surface.gl;
      if (!gl) return;
      program = createProgram(gl, VERTEX, DOT_FRAGMENT);
      uniforms = {};
      for (const name of [
        'uBands', 'uFlow', 'uTime', 'uKick', 'uMid', 'uTreble', 'uEnergy',
        'uAlive', 'uSpark', 'uAspect', 'uPointSize', 'uRipples',
      ]) {
        uniforms[name] = gl.getUniformLocation(program, name);
      }
      bands = new BandTexture(gl, 11);

      let s = 4242;
      const rnd = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
      const seeds = new Float32Array(PARTICLES * 4);
      for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
      vao = gl.createVertexArray();
      buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    },

    // The dots are placed on the GPU, so a new size needs nothing rebuilt.
    resize() {},

    draw({ width, height, dpr }: Surface, frame: AudioFrame) {
      if (!gl || !program || !bands) return;
      gl.viewport(0, 0, Math.round(width * dpr), Math.round(height * dpr));
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      alive = approach(alive, frame.silent ? 0 : 1, frame.silent ? 0.8 : 0.3, frame.dt);
      flow += frame.dt * (0.08 + frame.energy * 0.42 * alive + frame.kick * 0.5);
      spark = frame.beatHit && frame.beatStrength > 0.7 ? 1 : approach(spark, 0, 0.22, frame.dt);
      ripples.update(frame, 0.7);
      bands.update(frame.live);

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);

      gl.uniform1i(uniforms.uBands, 0);
      gl.uniform1f(uniforms.uFlow, flow);
      gl.uniform1f(uniforms.uTime, frame.time);
      gl.uniform1f(uniforms.uKick, frame.kick);
      gl.uniform1f(uniforms.uMid, frame.mid);
      gl.uniform1f(uniforms.uTreble, frame.treble);
      gl.uniform1f(uniforms.uEnergy, frame.energy);
      gl.uniform1f(uniforms.uAlive, alive);
      gl.uniform1f(uniforms.uSpark, spark);
      gl.uniform1f(uniforms.uAspect, width / Math.max(1, height));
      gl.uniform1f(uniforms.uPointSize, clamp(Math.sqrt(width * height) / 620, 0.9, 1.8) * dpr);
      gl.uniform2fv(uniforms.uRipples, ripples.data.subarray(0, RIPPLE_SLOTS * 2));
      gl.drawArrays(gl.POINTS, 0, PARTICLES);
      gl.bindVertexArray(null);
    },

    dispose() {
      if (!gl) return;
      bands?.dispose();
      if (program) gl.deleteProgram(program);
      if (vao) gl.deleteVertexArray(vao);
      if (buffer) gl.deleteBuffer(buffer);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl = null;
      program = null;
    },
  };
}
