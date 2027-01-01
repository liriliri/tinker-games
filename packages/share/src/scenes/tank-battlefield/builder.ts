import * as THREE from 'three'
import sortBy from 'licia/sortBy'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { SurfaceMaps } from '../../lib/textures/texture'
import { FIELD_BLOCKS, FIELD_SIZE, HALF_FIELD } from './constants'
import { cellToWorld, type TankBattlefieldLayout } from './layout'
import {
  createSlabMaterial,
  createWorldUvRoundedBox,
} from './models/slab'

/**
 * Ironfrontier border, half-scale. Wall is centred near deck level (lower
 * half buried) so posts rise above the crown.
 */
export function buildBorderRail(
  target: THREE.Object3D,
  borderMaps: SurfaceMaps,
  islandY: number,
) {
  const s = 0.5
  const height = 2.6 * s
  const thick = 0.55
  const center = HALF_FIELD + thick / 2
  const longLen = FIELD_SIZE + thick * 2
  const shortLen = FIELD_SIZE
  const mat = createSlabMaterial(borderMaps)

  const wallY = islandY - 0.05 * s
  const segs: Array<[number, number, number, number]> = [
    [0, -center, longLen, thick],
    [0, center, longLen, thick],
    [-center, 0, thick, shortLen],
    [center, 0, thick, shortLen],
  ]
  const geos: THREE.BufferGeometry[] = []
  for (const [x, z, w, d] of segs) {
    const g = createWorldUvRoundedBox(w, height, d, 0.12 * s, 2)
    g.translate(x, wallY, z)
    geos.push(g)
  }
  const wall = new THREE.Mesh(mergeGeometries(geos)!, mat)
  wall.castShadow = true
  wall.receiveShadow = true
  target.add(wall)
  for (const g of geos) g.dispose()

  const postSize = Math.max(thick * 1.35, 0.72)
  const wallBottom = wallY - height / 2
  const wallTop = wallY + height / 2
  const postBottom = wallBottom - 0.08
  const postTop = wallTop + 0.22
  const postH = postTop - postBottom
  const postGeo = createWorldUvRoundedBox(postSize, postH, postSize, 0.1 * s, 2)
  const posts = new THREE.InstancedMesh(postGeo, mat, 12)
  posts.castShadow = true
  posts.receiveShadow = true
  const mid = FIELD_SIZE * 0.35
  const postsXZ: Array<[number, number]> = [
    [-center, -center],
    [center, -center],
    [-center, center],
    [center, center],
    [-center, -mid],
    [center, -mid],
    [-center, mid],
    [center, mid],
    [-mid, -center],
    [mid, -center],
    [-mid, center],
    [mid, center],
  ]
  const postY = (postBottom + postTop) / 2
  const matrix = new THREE.Matrix4()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3(1, 1, 1)
  postsXZ.forEach(([x, z], index) => {
    matrix.compose(new THREE.Vector3(x, postY, z), quat, scale)
    posts.setMatrixAt(index, matrix)
  })
  posts.instanceMatrix.needsUpdate = true
  target.add(posts)
}

function mergeIntervals(raw: Array<[number, number]>) {
  if (raw.length === 0) return [] as Array<[number, number]>
  const sorted = sortBy(raw, (item) => item[0])
  const out: Array<[number, number]> = [[sorted[0][0], sorted[0][1]]]
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i]
    const last = out[out.length - 1]
    if (cur[0] <= last[1] + 1e-4) last[1] = Math.max(last[1], cur[1])
    else out.push([cur[0], cur[1]])
  }
  return out
}

export interface RiverCurbSpan {
  x: number
  z: number
  length: number
  rotY: number
}

/** Merge river perimeter edges into continuous concrete curb spans. */
export function collectRiverCurbSpans(
  layout: TankBattlefieldLayout,
  deckLip = 0.06,
): RiverCurbSpan[] {
  const curbOffset = 0.5 - deckLip
  const horiz = new Map<number, Array<[number, number]>>()
  const vert = new Map<number, Array<[number, number]>>()
  const addInterval = (
    map: Map<number, Array<[number, number]>>,
    key: number,
    a: number,
    b: number,
  ) => {
    const list = map.get(key)
    const pair: [number, number] = [Math.min(a, b), Math.max(a, b)]
    if (list) list.push(pair)
    else map.set(key, [pair])
  }
  const isRiver = (col: number, row: number) =>
    col >= 0 &&
    row >= 0 &&
    col < FIELD_BLOCKS &&
    row < FIELD_BLOCKS &&
    !!layout.rivers[row * FIELD_BLOCKS + col]
  const alongEnd = (orthoRiver: boolean, diagRiver: boolean, inward: number) => {
    if (!orthoRiver) return inward * curbOffset
    if (!diagRiver) return inward * 0.5
    return inward * (1 - curbOffset)
  }

  for (let cell = 0; cell < FIELD_BLOCKS * FIELD_BLOCKS; cell += 1) {
    if (!layout.rivers[cell]) continue
    const rect = layout.cellRect(cell)
    const col = cell % FIELD_BLOCKS
    const row = (cell / FIELD_BLOCKS) | 0
    const world = cellToWorld(rect.x + 0.5, rect.y + 0.5)
    const cx = world.x
    const cz = world.z
    if (!isRiver(col + 1, row)) {
      addInterval(
        vert,
        cx + curbOffset,
        cz + alongEnd(isRiver(col, row - 1), isRiver(col + 1, row - 1), -1),
        cz + alongEnd(isRiver(col, row + 1), isRiver(col + 1, row + 1), 1),
      )
    }
    if (!isRiver(col - 1, row)) {
      addInterval(
        vert,
        cx - curbOffset,
        cz + alongEnd(isRiver(col, row - 1), isRiver(col - 1, row - 1), -1),
        cz + alongEnd(isRiver(col, row + 1), isRiver(col - 1, row + 1), 1),
      )
    }
    if (!isRiver(col, row + 1)) {
      addInterval(
        horiz,
        cz + curbOffset,
        cx + alongEnd(isRiver(col - 1, row), isRiver(col - 1, row + 1), -1),
        cx + alongEnd(isRiver(col + 1, row), isRiver(col + 1, row + 1), 1),
      )
    }
    if (!isRiver(col, row - 1)) {
      addInterval(
        horiz,
        cz - curbOffset,
        cx + alongEnd(isRiver(col - 1, row), isRiver(col - 1, row - 1), -1),
        cx + alongEnd(isRiver(col + 1, row), isRiver(col + 1, row - 1), 1),
      )
    }
  }

  const spans: RiverCurbSpan[] = []
  for (const [z, raw] of horiz) {
    for (const [a, b] of mergeIntervals(raw)) {
      spans.push({ x: (a + b) / 2, z, length: Math.max(b - a, 0.08), rotY: 0 })
    }
  }
  for (const [x, raw] of vert) {
    for (const [a, b] of mergeIntervals(raw)) {
      spans.push({
        x,
        z: (a + b) / 2,
        length: Math.max(b - a, 0.08),
        rotY: Math.PI / 2,
      })
    }
  }
  return spans
}

export function hasSnowCells(layout: TankBattlefieldLayout): boolean {
  for (let i = 0; i < layout.snows.length; i += 1) {
    if (layout.snows[i]) return true
  }
  return false
}

export function fillForestInstances(
  mesh: THREE.InstancedMesh,
  layout: TankBattlefieldLayout,
  groundY: number,
  hasSnow: boolean,
): number {
  const treeSlots = hasSnow
    ? [0, 1, 2, 4, 6, 7, 8]
    : [0, 1, 2, 3, 4, 5, 6, 7, 8]
  const matrix = new THREE.Matrix4()
  let count = 0
  for (let cell = 0; cell < FIELD_BLOCKS * FIELD_BLOCKS; cell += 1) {
    if (!layout.forests[cell]) continue
    const rect = layout.cellRect(cell)
    const centreX = rect.x + 0.5
    const centreY = rect.y + 0.5
    for (const i of treeSlots) {
      const gx = (i % 3) - 1
      const gz = ((i / 3) | 0) - 1
      const jitter = ((cell * 17 + i * 31) % 100) / 100
      const ox = gx * 0.28 + (jitter - 0.5) * 0.1
      const oz =
        gz * 0.28 + (((cell * 13 + i * 19) % 100) / 100 - 0.5) * 0.1
      const world = cellToWorld(centreX + ox, centreY + oz)
      const scale = 0.95 + ((cell + i) % 4) * 0.08
      matrix.compose(
        new THREE.Vector3(world.x, groundY, world.z),
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(0, (cell * 1.7 + i * 0.9) % (Math.PI * 2), 0),
        ),
        new THREE.Vector3(scale, scale, scale),
      )
      mesh.setMatrixAt(count++, matrix)
    }
  }
  mesh.count = count
  mesh.instanceMatrix.needsUpdate = true
  return count
}
