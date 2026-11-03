import { createCascade } from './modes/cascade';
import { createDots } from './modes/dots';
import { createLyrics } from './modes/lyrics';
import { createOrbits } from './modes/orbits';
import { createParticles } from './modes/particles';
import { createRadial } from './modes/radial';
import { createSpectrum } from './modes/spectrum';
import { createWaveform } from './modes/waveform';
import type { VisualizerFactory } from './types';

export interface VisualizerEntry {
  id: string;
  name: string;
  blurb: string;
  /** Whether the colour toggle does anything for this mode. */
  supportsColor?: boolean;
  /** Draws with WebGL2 rather than a 2D canvas. */
  gl?: boolean;
  create: VisualizerFactory;
}

/**
 * The only place the app knows which modes exist. Dropping a new module in
 * `modes/` and adding a line here is the whole integration.
 */
export const VISUALIZERS: VisualizerEntry[] = [
  { id: 'spectrum', name: 'Spectrum', blurb: 'Log-spaced frequency bars with falling peak caps', create: createSpectrum },
  { id: 'particles', name: 'Particles', blurb: 'A field of drifting dust that the music moves', gl: true, create: createParticles },
  { id: 'waveform', name: 'Waveform', blurb: 'Live waveform trailing its own recent history', create: createWaveform },
  { id: 'radial', name: 'Radial', blurb: 'Circular spectrum around the live waveform, bass at the bottom', create: createRadial },
  {
    id: 'cascade',
    name: 'Cascade',
    blurb: 'Scrolling spectrogram of the last few seconds',
    supportsColor: true,
    create: createCascade,
  },
  { id: 'orbits', name: 'Orbits', blurb: 'A satellite per band, orbiting a core that breathes with the bass', create: createOrbits },
  {
    id: 'dots',
    name: 'Mirage',
    blurb: 'A picture made of dots and smoke that moves with the music',
    supportsColor: true,
    gl: true,
    create: createDots,
  },
  { id: 'lyrics', name: 'Lyrics', blurb: 'Timed lyrics that follow the track, line by line', create: createLyrics },
];

export const DEFAULT_VISUALIZER = VISUALIZERS[0].id;

export function getVisualizer(id: string): VisualizerEntry {
  return VISUALIZERS.find((v) => v.id === id) ?? VISUALIZERS[0];
}

export function nextVisualizerId(id: string, dir = 1): string {
  const i = VISUALIZERS.findIndex((v) => v.id === id);
  const base = i === -1 ? 0 : i;
  const next = (base + dir + VISUALIZERS.length) % VISUALIZERS.length;
  return VISUALIZERS[next].id;
}
