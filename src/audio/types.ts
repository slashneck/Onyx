/**
 * One frame of live audio analysis. This is the entire contract between the
 * audio engine and a visualizer module — modes never touch the player.
 *
 * Everything normalised to 0..1 is calibrated the same way: a dBFS measurement
 * mapped across the engine's display range, so a value means the same thing
 * whichever field it came from.
 */
export interface AudioFrame {
  /** Time-domain samples, -1..1. */
  wave: Float32Array;
  /** Perceptually spaced + smoothed spectrum, 0..1, length = BANDS. */
  bands: Float32Array;
  /** Per-band high-water marks with hold-and-fall, 0..1, length = BANDS. */
  peaks: Float32Array;
  /** Band energies, 0..1, averaged from `bands` so they share its calibration. */
  bass: number;
  mid: number;
  treble: number;
  /** Overall loudness on an amplitude scale, 0..1. */
  level: number;
  /** Overall loudness on a dB scale, 0..1 — perceptually linear. */
  loudness: number;
  /**
   * Each band against its own recent range, 0..1, length = BANDS. Less accurate
   * as a measurement than `bands`, but it keeps real contrast on loud masters.
   */
  live: Float32Array;
  /** Overall level against the last stretch of the track: verse low, chorus high. */
  energy: number;
  /** Envelope of the low end jumping above its recent average, 0..1. */
  kick: number;
  /** How the last beat compared to recent ones, 0..1. Holds until the next beat. */
  beatStrength: number;
  /** Decaying beat envelope, 0..1. */
  beat: number;
  /** True only on the frame a transient was detected. */
  beatHit: boolean;
  /** Estimated tempo, or 0 when there isn't a confident reading. */
  bpm: number;
  /**
   * Position within the current beat, 0..1, predicted from the tempo grid.
   * Lets a visual anticipate the beat instead of only reacting after it lands.
   */
  beatPhase: number;
  /** How much to trust `bpm` and `beatPhase`, 0..1. */
  beatConfidence: number;
  /** Spectral centroid as a position along the band axis, 0..1 — brightness. */
  centroid: number;
  /** True when the input is below the noise floor or nothing is playing. */
  silent: boolean;
  /** Seconds since the engine started. */
  time: number;
  /** Seconds since the previous frame, clamped. */
  dt: number;
  sampleRate: number;
  playing: boolean;
  /** Playback position in seconds — modes that follow the track need it. */
  position: number;
}

/** Number of perceptual bands exposed to visualizers via `frame.bands`. */
export const BANDS = 96;
