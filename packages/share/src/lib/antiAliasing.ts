import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'
import type { WebGLRenderer, WebGLRenderTarget } from 'three'

// Halton(2,3), the standard TAA jitter sequence.
function halton(index: number, base: number): number {
  let f = 1,
    r = 0,
    i = index
  while (i > 0) {
    f /= base
    r += f * (i % base)
    i = Math.floor(i / base)
  }
  return r
}
export const taaJitter: [number, number][] = []
for (let i = 1; i <= 8; i++)
  taaJitter.push([halton(i, 2) - 0.5, halton(i, 3) - 0.5])

// Allocate edge and weight buffers only when SMAA is selected.
export class SpatialAA {
  private pass?: SMAAPass

  renderSMAA(
    renderer: WebGLRenderer,
    input: WebGLRenderTarget,
    output: WebGLRenderTarget,
  ) {
    if (!this.pass) {
      this.pass = new SMAAPass()
      // The edge shader discards non-edges. Clear stale edges between frames.
      this.pass.clear = true
      this.pass.setSize(input.width, input.height)
    }
    this.pass.render(renderer, output, input, 0, false)
  }

  setSize(width: number, height: number) {
    this.pass?.setSize(width, height)
  }

  dispose() {
    this.pass?.dispose()
    this.pass = undefined
  }
}
