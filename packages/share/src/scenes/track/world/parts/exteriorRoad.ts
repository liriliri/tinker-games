import * as THREE from 'three'
import type { Environment } from '../environment'
import { appendGridIndices, ribbonGeometry } from '../geometry'

const spacing = 24
const halfWidth = 4.4
const maxGrade = 0.14
const moves = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const

type QueueEntry = { state: number; cost: number }

class RouteQueue {
  private entries: QueueEntry[] = []

  push(entry: QueueEntry) {
    const entries = this.entries
    let index = entries.length
    entries.push(entry)
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (entries[parent].cost <= entry.cost) break
      entries[index] = entries[parent]
      index = parent
    }
    entries[index] = entry
  }

  pop() {
    const entries = this.entries
    const first = entries[0]
    const tail = entries.pop()
    if (!tail || !entries.length) return first
    let index = 0
    while (index * 2 + 1 < entries.length) {
      let child = index * 2 + 1
      if (
        child + 1 < entries.length &&
        entries[child + 1].cost < entries[child].cost
      )
        child++
      if (entries[child].cost >= tail.cost) break
      entries[index] = entries[child]
      index = child
    }
    entries[index] = tail
    return first
  }
}

export function surveyRoadSection(
  env: Environment,
  x: number,
  z: number,
  dx: number,
  dz: number,
  infield = false,
  width = halfWidth,
) {
  const row = [-width, 0, width].map((offset) => {
    const px = x + dz * offset
    const pz = z - dx * offset
    return new THREE.Vector3(px, env.terrainHeightAt(px, pz), pz)
  })
  if (
    row.some(
      ({ x, z }) => env.infield(x, z) !== infield || !env.isSiteClear(x, z, 3),
    )
  )
    return
  const heights = row.map(({ y }) => y)
  const crown = Math.max(...heights)
  if (crown - Math.min(...heights) > 1.15) return
  for (const vertex of row) vertex.y = crown + 0.1
  return row
}

function roadRows(env: Environment, points: THREE.Vector3[]) {
  const rows: THREE.Vector3[][] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const length = a.distanceTo(b)
    if (!length) continue
    const steps = Math.ceil(length / 4)
    for (let j = i === 1 ? 0 : 1; j <= steps; j++) {
      const t = j / steps
      const row = surveyRoadSection(
        env,
        THREE.MathUtils.lerp(a.x, b.x, t),
        THREE.MathUtils.lerp(a.z, b.z, t),
        (b.x - a.x) / length,
        (b.z - a.z) / length,
      )
      if (!row) return
      const previous = rows.at(-1)
      if (
        previous &&
        Math.abs(previous[1].y - row[1].y) > (maxGrade * length) / steps
      )
        return
      rows.push(row)
    }
  }
  return rows.length > 1 ? rows : undefined
}

/** Search the entire exterior before reserving any road or frontage. */
export function planExteriorRoad(
  env: Environment,
  junction: THREE.Vector3,
  tangent: THREE.Vector3,
) {
  const { minX, minZ, maxX, maxZ } = env.bounds
  const left = Math.ceil((junction.x - minX + 96) / spacing)
  const right = Math.ceil((maxX - junction.x + 96) / spacing)
  const top = Math.ceil((junction.z - minZ + 96) / spacing)
  const bottom = Math.ceil((maxZ - junction.z + 96) / spacing)
  const columns = left + right + 1
  const rows = top + bottom + 1
  const origin = top * columns + left
  const pointAt = (index: number) =>
    new THREE.Vector3(
      junction.x + ((index % columns) - left) * spacing,
      0,
      junction.z + (Math.floor(index / columns) - top) * spacing,
    )
  const edgeCosts = new Float32Array(columns * rows * moves.length).fill(-1)
  const reverseMoves = moves.length - 1

  function route(sign: number, blocked: Set<number>) {
    const start = edgeCosts.length
    const distance = new Float64Array(start + 1).fill(Infinity)
    const previous = new Int32Array(start + 1).fill(-1)
    const queue = new RouteQueue()
    distance[start] = 0
    queue.push({ state: start, cost: 0 })
    while (true) {
      const current = queue.pop()
      if (!current) return
      const { state, cost } = current
      if (cost !== distance[state]) continue
      const cell = state === start ? origin : Math.floor(state / moves.length)
      const x = cell % columns
      const z = Math.floor(cell / columns)
      const a = pointAt(cell)
      const progress =
        ((a.x - junction.x) * tangent.x + (a.z - junction.z) * tangent.z) * sign
      if (
        (x === 0 || z === 0 || x === columns - 1 || z === rows - 1) &&
        progress > 140
      ) {
        const path = [cell]
        for (
          let parent = previous[state];
          parent !== start;
          parent = previous[parent]
        )
          path.push(Math.floor(parent / moves.length))
        return [origin, ...path.reverse()]
      }

      for (const [direction, [dx, dz]] of moves.entries()) {
        const nx = x + dx
        const nz = z + dz
        if (nx < 0 || nz < 0 || nx >= columns || nz >= rows) continue
        const next = nz * columns + nx
        if (next === origin || blocked.has(next)) continue
        const length = Math.hypot(dx, dz)
        if (
          state === start &&
          (dx * tangent.x + dz * tangent.z) * sign < length * 0.45
        )
          continue
        const edge = cell * moves.length + direction
        const nextState = next * moves.length + direction
        if (edgeCosts[edge] < 0) {
          const b = pointAt(next)
          const sections = roadRows(env, [a, b])
          const grade = sections
            ? Math.abs(sections.at(-1)![1].y - sections[0][1].y) /
              (length * spacing)
            : 0
          const weight = sections
            ? length * spacing * (1 + 30 * grade ** 2)
            : Infinity
          edgeCosts[edge] = weight
          edgeCosts[next * moves.length + reverseMoves - direction] = weight
        }
        const prior = state === start ? undefined : moves[state % moves.length]
        const cosine = prior
          ? (prior[0] * dx + prior[1] * dz) / (Math.hypot(...prior) * length)
          : 1
        if (cosine < 0) continue
        const candidate = cost + edgeCosts[edge] + 44 * (1 - cosine)
        if (candidate >= distance[nextState]) continue
        distance[nextState] = candidate
        previous[nextState] = state
        queue.push({ state: nextState, cost: candidate })
      }
    }
  }

  const ahead = route(1, new Set())
  const behind = route(-1, new Set(ahead?.slice(1)))
  if (!ahead && !behind) return
  const path = [
    ...(behind?.slice(1).reverse() ?? []),
    ...(ahead ?? [origin]),
  ].map(pointAt)
  const smooth = [path[0]]
  for (let i = 1; i < path.length; i++) {
    smooth.push(
      path[i - 1].clone().lerp(path[i], 0.23),
      path[i - 1].clone().lerp(path[i], 0.77),
    )
    if (path[i].distanceTo(junction.clone().setY(0)) < 1) smooth.push(path[i])
  }
  smooth.push(path.at(-1)!)
  return roadRows(env, smooth) ?? roadRows(env, path)
}

export function addServiceRoadMesh(
  env: Environment,
  rows: THREE.Vector3[][],
  name: string,
  brightness: number,
) {
  const positions: number[] = []
  const uv: number[] = []
  const colours: number[] = []
  const indices: number[] = []
  let distance = 0
  for (const [i, row] of rows.entries()) {
    for (const [column, vertex] of row.entries()) {
      positions.push(vertex.x, vertex.y, vertex.z)
      uv.push(vertex.x / 4, vertex.z / 4)
      const shade = brightness * (column === 1 ? 1 : 0.87)
      colours.push(shade, shade * 0.98, shade * 0.93)
    }
    if (!i) continue
    env.accessBounds.push(
      new THREE.Box3().setFromPoints([...rows[i - 1], ...row]),
    )
    distance += row[1].distanceTo(rows[i - 1][1])
  }
  appendGridIndices(indices, rows.length, 3, 0, true)
  const road = new THREE.Mesh(
    ribbonGeometry(positions, uv, colours, indices),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
  )
  road.name = name
  road.receiveShadow = true
  env.group.add(road)
  return distance
}

export function buildExteriorRoad(
  env: Environment,
  rows: THREE.Vector3[][],
  entrance: THREE.Vector3,
) {
  const length = addServiceRoadMesh(env, rows, 'ExteriorMainRoad', 0.31)
  let nextFrontage = 22
  let distance = 0
  const candidates: (typeof env.streetFrontages)[] = [[], []]
  const flush = (side: number) => {
    if (candidates[side].length >= 3)
      env.streetFrontages.push(...candidates[side])
    candidates[side] = []
  }
  const stop = length - 22
  for (let i = 1; i < rows.length; i++) {
    const center = rows[i][1]
    distance += center.distanceTo(rows[i - 1][1])
    if (distance < nextFrontage || distance > stop) continue
    nextFrontage += 19
    const right = rows[i][2].clone().sub(center).setY(0).normalize()
    for (const [index, side] of [-1, 1].entries()) {
      const position = center.clone().addScaledVector(right, side * 13.5)
      const distanceToEntrance = Math.hypot(
        position.x - entrance.x,
        position.z - entrance.z,
      )
      const development = env.densityFields.townDensity(position.x, position.z)
      if (
        (distanceToEntrance > 370 && development < 0.55) ||
        env.infield(position.x, position.z) ||
        !env.isSiteClear(position.x, position.z, 7, 0.1)
      ) {
        flush(index)
        continue
      }
      candidates[index].push({
        position,
        facing: right.clone().multiplyScalar(-side),
        mainRoad: true,
      })
    }
  }
  flush(0)
  flush(1)
}
