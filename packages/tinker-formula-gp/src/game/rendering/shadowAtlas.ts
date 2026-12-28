import * as THREE from 'three'
import type { Sample } from '../circuit/types'

// Reserve the lower-left quadrant for scenery outside the circuit corridor.
// Each detail tile includes neighbours for the bilinear tent filter.
export const BORDER = 3
export const GRID = 32

export class ShadowAtlas {
  // Four 8-bit page indices per word keep the shader within 16 texture units.
  readonly pages = new Uint32Array((GRID * GRID) / 4)
  readonly largeRow = { value: 0 }
  readonly layout = new THREE.Vector4()

  constructor(private readonly samples: readonly Sample[]) {}

  bake(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.OrthographicCamera,
    target: THREE.WebGLRenderTarget,
    projection: THREE.Matrix4,
  ) {
    const { left, right, bottom, top } = camera
    const width = right - left
    const height = top - bottom
    const cells = new Set<number>()
    const priority = new Set<number>()
    const lap = this.samples[this.samples.length - 1].s
    const p = new THREE.Vector3()
    let nx = GRID,
      ny = GRID
    let span = 64
    do {
      cells.clear()
      priority.clear()
      nx = Math.min(GRID, Math.ceil(width / span))
      ny = Math.min(GRID, Math.ceil(height / span))
      // Cover both barriers, pit buildings and the track between them.
      for (const sample of this.samples) {
        for (let offset = -40; offset <= 40; offset += 8) {
          p.copy(sample.position)
            .addScaledVector(sample.right, offset)
            .applyMatrix4(projection)
          const x = Math.floor((p.x * 0.5 + 0.5) * nx)
          const y = Math.floor((p.y * 0.5 + 0.5) * ny)
          if (x < 0 || x >= nx || y < 0 || y >= ny) continue
          const cell = y * GRID + x
          cells.add(cell)
          if (Math.min(sample.s, lap - sample.s) < 155) priority.add(cell)
        }
      }
      span *= 1.25
    } while (
      cells.size - priority.size + 32 * Math.ceil(priority.size / 8) > 192 ||
      priority.size > 32
    )

    // An even number of slots keeps the overview boundary pixel-aligned.
    let slots = 4
    const regular = cells.size - priority.size
    // Reserve complete pairs of rows for 2x2 pages along the pit straight.
    const rowsForPits = () => 2 * Math.ceil(priority.size / (slots / 2))
    while (
      rowsForPits() > slots / 2 ||
      regular > slots * (slots * 0.75 - rowsForPits())
    )
      slots += 4
    this.largeRow.value = slots - rowsForPits()
    const tile = Math.floor(target.width / slots)
    const inner = tile - 2 * BORDER
    this.pages.fill(0)
    this.layout.set(nx, ny, tile, (slots * tile) / 2)
    const view = target.viewport
    const half = this.layout.w
    try {
      view.set(0, 0, half, half)
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      let slot = 0
      let large = 0
      for (const cell of priority) cells.delete(cell)
      for (const cell of [...priority, ...cells]) {
        let col, row
        const big = priority.has(cell)
        if (big) {
          col = (large * 2) % slots
          row = slots - 2 - 2 * Math.floor(large++ / (slots / 2))
        } else {
          do {
            col = slot % slots
            row = Math.floor(slot++ / slots)
          } while (col < slots / 2 && row < slots / 2)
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
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        this.pages[cell >> 2] |= (row * 16 + col) << ((cell & 3) * 8)
      }
      console.info(
        `[formula] ${cells.size} track and ${priority.size} pit shadow tiles, ${(width / nx / (tile * 2 - 2 * BORDER)).toFixed(3)} m/texel in pits`,
      )
      return Math.max(width / nx, height / ny) / inner
    } finally {
      Object.assign(camera, { left, right, bottom, top })
      camera.updateProjectionMatrix()
      view.set(0, 0, target.width, target.height)
    }
  }
}
