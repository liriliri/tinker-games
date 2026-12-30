/** Wrap an angle into [-π, π). */
export function wrapAngle(a: number): number {
  const tau = Math.PI * 2
  a = (a + Math.PI) % tau
  if (a < 0) a += tau
  return a - Math.PI
}

/** Rec. 709 relative luminance of an RGB triple. */
export function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Yield to the browser for one animation frame during multi-pass pre-bakes. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}
