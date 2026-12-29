import * as THREE from 'three'
import type { VergeShadow } from './vergeShadow'
import type { Environment } from 'tinker-share/scenes/track/world/environment'

// Reserve the lower-left corner for scenery outside the circuit corridor.
// Each detail tile includes neighbours for the bilinear tent filter.
export const BORDER = 4
export const GRID = 32

export class ShadowAtlas {
  // Four 8-bit page indices per word keep the shader within 16 texture units.
  readonly pages = new Uint32Array((GRID * GRID) / 4)
  readonly largeRow = { value: 0 }
  readonly layout = new THREE.Vector4()

  constructor(private readonly environment: Environment) {}

  bake(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.OrthographicCamera,
    target: THREE.WebGLRenderTarget,
    projection: THREE.Matrix4,
    verge: VergeShadow,
  ) {
    const { left, right, bottom, top } = camera
    const width = right - left
    const height = top - bottom
    const { circuit } = this.environment
    const points: THREE.Vector3[] = []
    const pitPoints: THREE.Vector3[] = []
    // Project the actual corridor once, including wide run-offs and a margin
    // behind each wall. The pit lane still needs room for the garages.
    for (const [i, sample] of circuit.samples.entries()) {
      const pit = Math.min(sample.s, circuit.length - sample.s) < 155
      const list = pit ? pitPoints : points
      for (const side of [-1, 1]) {
        const wall = this.environment._outerBarrierWidth(i, side)
        const extent = Math.max(pit ? 40 : 0, wall + 5)
        // Sample the wall itself even if the margin crosses a page boundary.
        const steps = Math.ceil(extent / 6)
        for (let j = -1; j <= steps; j++) {
          const offset = side * (j < 0 ? wall : (extent * j) / steps)
          const p = sample.position
            .clone()
            .addScaledVector(sample.right, offset)
          p.y = this.environment._vergeY(i, side, offset)
          list.push(
            p.applyMatrix4(projection).multiplyScalar(0.5).addScalar(0.5),
          )
        }
      }
    }

    // Compare actual metres per texel. A finer grid can waste more space
    // when it forces another row of pages, especially along diagonal straights.
    let best = Infinity
    let slots = 0,
      nx = 0,
      ny = 0,
      overview = 0
    let cells = new Set<number>(),
      priority = new Set<number>()
    for (let divisions = GRID; divisions >= 1; divisions--) {
      const span = Math.max(width, height) / divisions
      const cols = Math.min(GRID, Math.ceil(width / span))
      const rows = Math.min(GRID, Math.ceil(height / span))
      const pits = new Set<number>()
      const regular = new Set<number>()
      const mark = (positions: THREE.Vector3[], out: Set<number>) => {
        for (const p of positions) {
          if (p.x < 0 || p.x >= 1 || p.y < 0 || p.y >= 1) continue
          const cell = Math.floor(p.y * rows) * GRID + Math.floor(p.x * cols)
          if (!pits.has(cell)) out.add(cell)
        }
      }
      mark(pitPoints, pits)
      mark(points, regular)
      // Page addresses have four bits per axis. Reserve pairs of rows for
      // double-size pit tiles and a square overview for distant scenery.
      for (let n = 4; n <= 16; n++) {
        const small = Math.ceil(n / 3)
        const firstPit = n - 2 * Math.ceil(pits.size / Math.floor(n / 2))
        if (firstPit < small || regular.size > firstPit * n - small * small)
          continue
        const pitch =
          Math.max(width / cols, height / rows) /
          (Math.floor(target.width / n) - 2 * BORDER)
        if (pitch < best) {
          best = pitch
          nx = cols
          ny = rows
          slots = n
          overview = small
          this.largeRow.value = firstPit
          cells = regular
          priority = pits
        }
        break
      }
    }
    const tile = Math.floor(target.width / slots)
    this.pages.fill(0)
    this.layout.set(nx, ny, tile, overview * tile)
    const view = target.viewport
    const overviewSize = this.layout.w
    const pass = verge.createPass(renderer, tile)
    verge.enabled.value = !!pass
    try {
      view.set(0, 0, overviewSize, overviewSize)
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      let slot = 0
      let large = 0
      for (const cell of [...priority, ...cells]) {
        let col, row
        const big = priority.has(cell)
        if (big) {
          col = (large % Math.floor(slots / 2)) * 2
          row = slots - 2 - 2 * Math.floor(large++ / Math.floor(slots / 2))
        } else {
          do {
            col = slot % slots
            row = Math.floor(slot++ / slots)
          } while (col < overview && row < overview)
        }
        const side = big ? tile * 2 : tile
        const x = cell % GRID
        const y = Math.floor(cell / GRID)
        const pad = BORDER / (side - 2 * BORDER)
        camera.left = left + ((x - pad) * width) / nx
        camera.right = left + ((x + 1 + pad) * width) / nx
        camera.bottom = bottom + ((y - pad) * height) / ny
        camera.top = bottom + ((y + 1 + pad) * height) / ny
        camera.updateProjectionMatrix()
        view.set(col * tile, row * tile, side, side)
        if (pass) pass.draw(scene, camera, target)
        else {
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
        }
        this.pages[cell >> 2] |= (row * 16 + col) << ((cell & 3) * 8)
      }
      console.info(
        `[formula] ${cells.size} track and ${priority.size} pit shadow tiles, ${(Math.max(width / nx, height / ny) / (tile * 2 - 2 * BORDER)).toFixed(3)} m/texel in pits`,
      )
      return best
    } finally {
      pass?.dispose()
      Object.assign(camera, { left, right, bottom, top })
      camera.updateProjectionMatrix()
      view.set(0, 0, target.width, target.height)
    }
  }
}
