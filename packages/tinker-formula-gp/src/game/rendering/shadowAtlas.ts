import * as THREE from 'three'
import type { Environment } from 'tinker-share/scenes/track/world/environment'
import { nextFrame } from '../../lib/util'
import type { VergeShadow } from './vergeShadow'

// Reserve the lower-left corner for scenery outside the circuit corridor.
// Each detail tile includes neighbours for the bilinear tent filter.
export const BORDER = 4
export const GRID = 32

// Uniform contents belong to the linked program, even across material and scene changes.
type PageSlot = 'uStaticShadowPages' | 'uBakedGIPages'
const uploadedPages = new WeakMap<object, Partial<Record<PageSlot, object>>>()

// One byte per cell: tile column in the low nibble, row in the high nibble.
export class PageTable {
  readonly cells = new Uint8Array(GRID * GRID)
  readonly value: THREE.DataTexture | Uint32Array

  private revision = {}

  uniform(
    renderer: THREE.WebGLRenderer,
    material: THREE.Material,
    slot: PageSlot,
  ) {
    // Samplers must still bind a texture unit on every material switch.
    if (this.value instanceof THREE.DataTexture) return this
    const table = this
    return {
      value: this.value,
      get needsUpdate() {
        // Three checks this immediately before uploading. Fall back to a normal
        // upload if the renderer no longer exposes the current program.
        const props = renderer.properties.get(material) as {
          currentProgram?: object
        }
        const program = props.currentProgram
        if (!program) return true
        let slots = uploadedPages.get(program)
        if (!slots) {
          slots = {}
          uploadedPages.set(program, slots)
        }
        if (slots[slot] === table.revision) return false
        slots[slot] = table.revision
        return true
      },
    }
  }

  constructor(maxTextures: number) {
    // Keep the packed uniform path on devices without two spare samplers.
    this.value =
      maxTextures >= 18
        ? new THREE.DataTexture(
            this.cells,
            GRID,
            GRID,
            THREE.RedIntegerFormat,
            THREE.UnsignedByteType,
          )
        : new Uint32Array(this.cells.length / 4)
  }

  update() {
    if (this.value instanceof THREE.DataTexture) {
      this.value.needsUpdate = true
      return
    }
    this.revision = {}
    const bytes = new DataView(this.cells.buffer)
    for (let i = 0; i < this.value.length; i++) {
      this.value[i] = bytes.getUint32(i * 4, true)
    }
  }

  shader(name: string) {
    if (this.value instanceof THREE.DataTexture) {
      return `
        uniform highp usampler2D ${name};
        uint read${name.slice(1)}(ivec2 cell) {
          return texelFetch(${name}, cell, 0).r;
        }
      `
    }
    return `
      uniform highp uvec4 ${name}[${this.value.length / 4}];
      uint read${name.slice(1)}(ivec2 xy) {
        int cell = xy.y * ${GRID} + xy.x;
        uint word = ${name}[cell >> 4][(cell >> 2) & 3];
        return (word >> uint((cell & 3) * 8)) & 255u;
      }
    `
  }

  dispose() {
    if (this.value instanceof THREE.DataTexture) this.value.dispose()
  }
}

const GROUND_CORRIDOR_NAMES = new Set([
  'TrackSurface',
  'TrackLines',
  'StartLine',
  'GridBoxes',
  'PitSurface',
  'PitBoxes',
  'RunOff',
  'RunOffPaint',
  'Verge',
  'ServiceRoad',
  'Terrain',
  'TerrainSurround',
  'InfieldStreets',
  'ExteriorStreets',
  'InfieldStreetConnector',
  'ExteriorStreetConnector',
])

/** Shared classifier for track, pit, runoff, kerb, verge and terrain surface meshes. */
export function isGroundCorridorMesh(mesh: THREE.Mesh): boolean {
  const name = mesh.name || ''
  if (GROUND_CORRIDOR_NAMES.has(name)) return true
  if (name.startsWith('Kerb') || name.endsWith('Shoulder')) return true
  if (mesh.parent?.name === 'Kerbs') return true
  return false
}

export interface CorridorTile {
  cell: number
  col: number
  row: number
  side: number
  cx: number
  cy: number
  big: boolean
}

export interface PackedCorridorAtlas {
  best: number
  nx: number
  ny: number
  slots: number
  overview: number
  tile: number
  overviewSize: number
  firstPit: number
  regularCount: number
  pitCount: number
  tiles: CorridorTile[]
}

/** Fit a 32x32 page grid over normalized [0,1]^2 corridor points with double-res pit tiles and a corner overview. */
export function packCorridorAtlas(options: {
  width: number
  height: number
  atlasSize: number
  border?: number
  minDivisions?: number
  points: readonly { x: number; y: number }[]
  pitPoints: readonly { x: number; y: number }[]
  pages: Uint8Array
  layout: THREE.Vector4
}): PackedCorridorAtlas {
  const {
    width,
    height,
    atlasSize,
    border = BORDER,
    minDivisions = 1,
    points,
    pitPoints,
    pages,
    layout,
  } = options

  let best = Infinity
  let slots = 8,
    nx = 16,
    ny = 16,
    overview = 3,
    firstPitRow = 6
  let cells = new Set<number>(),
    priority = new Set<number>()

  for (let divisions = GRID; divisions >= minDivisions; divisions--) {
    const span = Math.max(width, height) / divisions
    const cols = Math.min(GRID, Math.ceil(width / span))
    const rows = Math.min(GRID, Math.ceil(height / span))
    const pits = new Set<number>()
    const regular = new Set<number>()
    const mark = (
      positions: readonly { x: number; y: number }[],
      out: Set<number>,
    ) => {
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
        (Math.floor(atlasSize / n) - 2 * border)
      if (pitch < best) {
        best = pitch
        nx = cols
        ny = rows
        slots = n
        overview = small
        firstPitRow = firstPit
        cells = regular
        priority = pits
      }
      break
    }
  }

  const tile = Math.floor(atlasSize / slots)
  const overviewSize = overview * tile
  pages.fill(0)
  layout.set(nx, ny, tile, overviewSize)

  const tiles: CorridorTile[] = []
  let slot = 0
  let large = 0
  for (const cell of [...priority, ...cells]) {
    let col: number, row: number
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
    const cx = cell % GRID
    const cy = Math.floor(cell / GRID)
    tiles.push({ cell, col, row, side, cx, cy, big })
    pages[cell] = row * 16 + col
  }

  return {
    best,
    nx,
    ny,
    slots,
    overview,
    tile,
    overviewSize,
    firstPit: firstPitRow,
    regularCount: cells.size,
    pitCount: priority.size,
    tiles,
  }
}

export class ShadowAtlas {
  readonly pages: PageTable
  readonly largeRow = { value: 0 }
  readonly layout = new THREE.Vector4()

  constructor(
    private readonly environment: Environment,
    maxTextures: number,
  ) {
    this.pages = new PageTable(maxTextures)
  }

  async bakeAsync(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.OrthographicCamera,
    target: THREE.WebGLRenderTarget,
    projection: THREE.Matrix4,
    verge: VergeShadow,
    sunDirection: THREE.Vector3,
    sceneCenter: THREE.Vector3,
    sceneRadius: number,
    onProgress?: (completed: number, total: number) => void,
  ): Promise<number> {
    const { left, right, bottom, top } = camera
    const width = right - left
    const height = top - bottom
    const { circuit } = this.environment
    const points: THREE.Vector3[] = []
    const pitPoints: THREE.Vector3[] = []

    for (const [i, sample] of circuit.samples.entries()) {
      const pit = Math.min(sample.s, circuit.length - sample.s) < 155
      const list = pit ? pitPoints : points
      for (const side of [-1, 1]) {
        const wall = this.environment._outerBarrierWidth(i, side)
        const extent = Math.max(pit ? 40 : 0, wall + 5)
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

    const packed = packCorridorAtlas({
      width,
      height,
      atlasSize: target.width,
      points,
      pitPoints,
      pages: this.pages.cells,
      layout: this.layout,
    })
    this.pages.update()
    this.largeRow.value = packed.firstPit

    const { best, nx, ny, tile, overviewSize, tiles } = packed
    const view = target.viewport
    const pass = verge.createPass(
      renderer,
      tile,
      overviewSize,
      sunDirection,
      sceneCenter,
      sceneRadius,
    )
    verge.enabled.value = !!pass
    const total = tiles.length + 1

    try {
      view.set(0, 0, overviewSize, overviewSize)
      if (pass) pass.draw(scene, camera, target)
      else {
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
      }
      onProgress?.(1, total)

      for (const [idx, t] of tiles.entries()) {
        const pad = BORDER / (t.side - 2 * BORDER)
        camera.left = left + ((t.cx - pad) * width) / nx
        camera.right = left + ((t.cx + 1 + pad) * width) / nx
        camera.bottom = bottom + ((t.cy - pad) * height) / ny
        camera.top = bottom + ((t.cy + 1 + pad) * height) / ny
        camera.updateProjectionMatrix()
        view.set(t.col * tile, t.row * tile, t.side, t.side)
        if (pass) pass.draw(scene, camera, target)
        else {
          renderer.setRenderTarget(target)
          renderer.render(scene, camera)
        }

        onProgress?.(idx + 2, total)
        if ((idx + 1) % 8 === 0) {
          const prevAuto = renderer.autoClear
          renderer.autoClear = true
          renderer.setRenderTarget(null)
          await nextFrame()
          renderer.autoClear = prevAuto
        }
      }
      console.info(
        `[formula] ${packed.regularCount} track and ${packed.pitCount} pit area-sun shadow tiles, ${(Math.max(width / nx, height / ny) / (tile * 2 - 2 * BORDER)).toFixed(3)} m/texel in pits`,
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
