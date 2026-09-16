/** Shared monochrome drawing helpers. Every colour in ONYX is a gray. */

export function white(alpha: number): string {
  return `rgba(255,255,255,${Math.max(0, Math.min(1, alpha)).toFixed(4)})`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Frame-rate independent easing toward a target.
 *
 * A plain `x += (target - x) * 0.2` per frame moves twice as fast on a 120 Hz
 * display as on a 60 Hz one, so the same visual behaved differently depending
 * on the monitor. Expressing it as a time constant fixes the behaviour in
 * seconds instead of frames.
 */
export function approach(current: number, target: number, tau: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-dt / Math.max(1e-4, tau)));
}

/** Deterministic pseudo-random in [0,1) — stable visuals across restarts. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Fades the previous frame instead of clearing it, leaving motion trails.
 *
 * This erases alpha (destination-out) rather than painting black over the
 * canvas: painting black would asymptote at a dim residue that never quite
 * disappears, and would hide the page background behind the canvas.
 */
export function fadeTrail(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  amount: number,
): void {
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = `rgba(0,0,0,${clamp01(amount).toFixed(4)})`;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
}

export function clear(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, width, height);
}

/** Vertical white gradient used by bars and columns. */
export function verticalGlow(
  ctx: CanvasRenderingContext2D,
  top: number,
  bottom: number,
  topAlpha: number,
  bottomAlpha: number,
): CanvasGradient {
  const g = ctx.createLinearGradient(0, top, 0, bottom);
  g.addColorStop(0, white(topAlpha));
  g.addColorStop(1, white(bottomAlpha));
  return g;
}

export function withGlow(
  ctx: CanvasRenderingContext2D,
  blur: number,
  alpha: number,
  fn: () => void,
): void {
  ctx.save();
  ctx.shadowColor = white(alpha);
  ctx.shadowBlur = blur;
  fn();
  ctx.restore();
}
