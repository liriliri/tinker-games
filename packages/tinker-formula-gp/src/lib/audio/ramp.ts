/** Binds ramps to the frame clock so every updater shares one timestamp. */
export const rampTo =
  (t: number) =>
  (p: AudioParam, x: number, tau: number): void => {
    p.setTargetAtTime(x, t, tau)
  }
