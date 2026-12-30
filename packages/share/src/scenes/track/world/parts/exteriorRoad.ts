import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import type { Environment } from '../environment'
import { appendGridIndices, ribbonGeometry } from '../geometry'
import { trackAsphaltMaps } from '../materials'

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
  const tangents = points.map((point, i) => {
    const before = point
      .clone()
      .sub(points[Math.max(0, i - 1)])
      .normalize()
    const after = points[Math.min(points.length - 1, i + 1)]
      .clone()
      .sub(point)
      .normalize()
    return before.add(after).normalize()
  })
  const tangent = new THREE.Vector3()
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const length = a.distanceTo(b)
    if (!length) continue
    const steps = Math.ceil(length / 4)
    for (let j = i === 1 ? 0 : 1; j <= steps; j++) {
      const t = j / steps
      tangent
        .copy(tangents[i - 1])
        .lerp(tangents[i], t)
        .normalize()
      const row = surveyRoadSection(
        env,
        THREE.MathUtils.lerp(a.x, b.x, t),
        THREE.MathUtils.lerp(a.z, b.z, t),
        tangent.x,
        tangent.z,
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

// Match the actual triangles of the existing road, including its grade.
export function roadHeightAt(
  rows: readonly THREE.Vector3[][],
  x: number,
  z: number,
): number | undefined {
  function triangleHeight(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
  ) {
    const bx = b.x - a.x
    const bz = b.z - a.z
    const cx = c.x - a.x
    const cz = c.z - a.z
    const area = bx * cz - bz * cx
    if (Math.abs(area) < 1e-6) return
    const u = ((x - a.x) * cz - (z - a.z) * cx) / area
    const v = (bx * (z - a.z) - bz * (x - a.x)) / area
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return
    return a.y + u * (b.y - a.y) + v * (c.y - a.y)
  }
  for (let i = 1; i < rows.length; i++) {
    const previous = rows[i - 1]
    const current = rows[i]
    for (let j = 0; j < 2; j++) {
      const y =
        triangleHeight(previous[j], previous[j + 1], current[j]) ??
        triangleHeight(previous[j + 1], current[j + 1], current[j])
      if (y !== undefined) return y
    }
  }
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

export function accessRoadMaterial(preview: boolean, shoulder = false) {
  return assets.material(
    shoulder ? 'env/accessRoad/shoulder' : 'env/accessRoad',
    () => {
      const { map, normalMap } = trackAsphaltMaps('service', preview)
      const surface = new THREE.MeshStandardMaterial({
        map,
        normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        vertexColors: true,
        roughness: 0.92,
        transparent: shoulder,
        depthWrite: !shoulder,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
      chainCompile(
        surface,
        shoulder ? 'access-road-shoulder' : 'access-road-aggregate',
        (shader) => {
          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
            float roadWear(vec2 p) {
              vec2 cell = floor(p);
              vec2 f = fract(p);
              f = f * f * (3.0 - 2.0 * f);
              vec4 seeds = dot(cell, vec2(123.7, 67.3)) + vec4(0.0, 123.7, 67.3, 191.0);
              vec4 n = fract(sin(seeds) * 43758.5453);
              return mix(mix(n.x, n.y, f.x), mix(n.z, n.w, f.x), f.y);
            }`,
            )
            .replace(
              '#include <map_fragment>',
              `vec3 aggregate = texture2D(map, vMapUv).rgb;
            float wear = roadWear(vMapUv * 1.7) * 0.64 + roadWear(vMapUv * 0.38) * 0.36;
            float grain = roadWear(vMapUv * 19.0);
            float resurfaced = smoothstep(0.47, 0.69, wear + (grain - 0.5) * 0.17);
            diffuseColor.rgb *= mix(vec3(1.0), clamp(aggregate * 8.0, 0.45, 1.65), 0.76);
            diffuseColor.rgb *= mix(vec3(0.66, 0.69, 0.74), vec3(1.17, 1.13, 1.05), resurfaced);
            diffuseColor.rgb *= 0.86 + grain * 0.28;
            ${shoulder ? 'diffuseColor.a *= mix(0.62, 1.0, grain);' : ''}`,
            )
        },
      )
      return surface
    },
  )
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
    accessRoadMaterial(env.detail === 'low'),
  )
  road.name = name
  road.receiveShadow = true
  env.group.add(road)
  // The outer edge sinks below the terrain, giving elevated ribbons a
  // sloped gravel shoulder and letting the ground interrupt the outline.
  const shoulderPositions: number[] = []
  const shoulderUvs: number[] = []
  const shoulderColours: number[] = []
  const shoulderIndices: number[] = []
  for (const side of [0, 2]) {
    const base = shoulderPositions.length / 3
    for (const row of rows) {
      const edge = row[side]
      const dx = edge.x - row[1].x
      const dz = edge.z - row[1].z
      const width = 1.05 + 0.25 * Math.sin(edge.x * 0.56 + edge.z * 0.31)
      const scale = width / Math.max(0.01, Math.hypot(dx, dz))
      const x = edge.x + dx * scale
      const z = edge.z + dz * scale
      const ground = env.terrainHeightAt(x, z)
      const outer = [x, Math.min(edge.y - 0.045, ground + 0.025), z, 0]
      const inner = [edge.x, edge.y - 0.025, edge.z, 1]
      for (const [px, py, pz, opacity] of side === 0
        ? [outer, inner]
        : [inner, outer]) {
        shoulderPositions.push(px, py, pz)
        shoulderUvs.push(px / 4, pz / 4)
        shoulderColours.push(
          brightness * 0.73,
          brightness * 0.62,
          brightness * 0.47,
          opacity,
        )
      }
    }
    appendGridIndices(shoulderIndices, rows.length, 2, base, true)
  }
  const shoulderGeometry = ribbonGeometry(
    shoulderPositions,
    shoulderUvs,
    null,
    shoulderIndices,
  )
  shoulderGeometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(shoulderColours, 4),
  )
  const shoulder = new THREE.Mesh(
    shoulderGeometry,
    accessRoadMaterial(env.detail === 'low', true),
  )
  shoulder.name = name + 'Shoulder'
  shoulder.receiveShadow = true
  env.group.add(shoulder)
  return distance
}

export function buildExteriorRoad(
  env: Environment,
  rows: THREE.Vector3[][],
  entrance: THREE.Vector3,
) {
  const length = addServiceRoadMesh(env, rows, 'ExteriorMainRoad', 0.16)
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
