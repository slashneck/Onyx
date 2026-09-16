import type { LyricLine } from '@shared/types';
import type { AudioFrame } from '../audio/types';

/** Canvas + geometry handed to a visualizer on every call. */
export interface Surface {
  ctx: CanvasRenderingContext2D;
  /** CSS pixels, not device pixels — the context is pre-scaled by dpr. */
  width: number;
  height: number;
  dpr: number;
}

/**
 * A self-contained visual mode. Modes receive audio analysis and a canvas and
 * draw exactly one frame. They know nothing about playback, the library, or
 * each other — adding a mode means adding a file and registering it.
 */
/** User-facing switches a mode may choose to honour. */
export interface VisualizerOptions {
  /**
   * ONYX is monochrome by default. Modes that can render a palette opt in here;
   * modes that ignore it stay black and white, which is the intended look.
   */
  colorMode: boolean;
  /** Timed lyrics for the current track, empty when there are none. */
  lyrics: LyricLine[];
  /** Shown by the lyrics mode when a track has no timings yet. */
  trackTitle: string;
}

export interface Visualizer {
  id: string;
  name: string;
  /** One-line description shown in the mode picker tooltip. */
  blurb: string;
  /** True if this mode does something with `colorMode`. */
  supportsColor?: boolean;
  /** Called whenever options change, and once before the first frame. */
  configure?(options: VisualizerOptions): void;
  /** Called when the mode becomes active, and after a resize. */
  init?(surface: Surface): void;
  /** Draw one frame. Required. */
  draw(surface: Surface, frame: AudioFrame): void;
  /** Release any retained buffers when the mode is swapped out. */
  dispose?(): void;
}

export type VisualizerFactory = () => Visualizer;
