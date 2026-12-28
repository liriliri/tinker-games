import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import { Mesh, Vector3, type Object3D } from 'three'
import { buildTrafficCar } from './body'
import { dimensions } from './types'

interface Surface {
  positions: number[]
  normals: number[]
  indices: number[]
}

// Gather in the rest pose. STR1 has one right-hand wheel, mirrored by the reader.
function collect(root: Object3D, skip: Set<Object3D>) {
  const groups = new Map<number, Surface>()
  const point = new Vector3()
  const normal = new Vector3()
  const inverse = root.matrixWorld.clone().invert()
  function visit(node: Object3D) {
    if (skip.has(node)) return
    if (node instanceof Mesh) {
      const geometry = node.geometry
      const matrix = inverse.clone().multiply(node.matrixWorld)
      const { position, normal: directions } = geometry.attributes
      const parts = Array.isArray(node.material)
        ? geometry.groups
        : [
            {
              start: 0,
              count: geometry.index?.count ?? position.count,
              materialIndex: 0,
            },
          ]
      for (const part of parts) {
        const material = Array.isArray(node.material)
          ? node.material[part.materialIndex!]
          : node.material
        // The STR1 renderer treats glazing as opaque, so leave projector covers off.
        if (material.userData.omitFromPacket) continue
        const finish = node.name.endsWith('Caliper')
          ? 16
          : material.userData.finish
        if (!Number.isInteger(finish)) throw new Error('Missing vehicle finish')
        let group = groups.get(finish)
        if (!group) {
          group = { positions: [], normals: [], indices: [] }
          groups.set(finish, group)
        }
        const local = new Map<number, number>()
        for (let i = part.start; i < part.start + part.count; i++) {
          const vertex = geometry.index?.getX(i) ?? i
          let index = local.get(vertex)
          if (index === undefined) {
            index = group.positions.length / 3
            local.set(vertex, index)
            point.fromBufferAttribute(position, vertex).applyMatrix4(matrix)
            normal
              .fromBufferAttribute(directions, vertex)
              .transformDirection(matrix)
            group.positions.push(point.x, point.y, point.z)
            group.normals.push(normal.x, normal.y, normal.z)
          }
          group.indices.push(index)
        }
      }
    }
    node.children.forEach(visit)
  }
  visit(root)
  return groups
}

// Estimate local exposure from a sparse grid of nearby surface samples.
function shade(vertices: number[], indices: number[]) {
  const occupied = new Set<number>()
  const cell = (x: number, y: number, z: number) =>
    Math.floor(x / 480) * 65536 +
    Math.floor(y / 480) * 256 +
    Math.floor(z / 480)
  for (let i = 0; i < vertices.length; i += 8)
    occupied.add(cell(vertices[i], vertices[i + 1], vertices[i + 2]))
  const adjacent = vertices.length / 8
  const weights = new Float32Array(adjacent)
  const sum = new Float32Array(adjacent)
  for (let i = 0; i < vertices.length; i += 8) {
    let blocked = 0
    for (let j = 0; j < 22; j++) {
      const y = (j + 0.5) / 11 - 1
      const radius = Math.sqrt(1 - y * y)
      const x = radius * Math.cos(j * 2.399963),
        z = radius * Math.sin(j * 2.399963)
      const facing =
        (x * vertices[i + 3] + y * vertices[i + 4] + z * vertices[i + 5]) /
        32000
      if (facing <= 0) continue
      for (let step = 1; step <= 7; step++) {
        const distance = step * 480 + 180
        if (
          occupied.has(
            cell(
              vertices[i] + x * distance,
              vertices[i + 1] + y * distance,
              vertices[i + 2] + z * distance,
            ),
          )
        ) {
          blocked += facing * (1 - step / 8)
          break
        }
      }
    }
    vertices[i + 7] = Math.max(
      vertices[i + 6] < 2 ? 140 : 48,
      255 - blocked * 39,
    )
  }
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1]
    let dot = 0
    for (let j = 3; j < 6; j++) dot += vertices[a * 8 + j] * vertices[b * 8 + j]
    const w = Math.max(0, dot / 32000 ** 2) ** 6
    sum[a] += w * vertices[b * 8 + 7]
    weights[a] += w
  }
  for (let i = 0; i < adjacent; i++) {
    const k = i * 8 + 7
    vertices[k] = Math.round(
      weights[i] ? (vertices[k] + sum[i] / weights[i]) / 2 : vertices[k],
    )
  }
}

function packet(groups: Map<number, Surface>, budget: number) {
  const vertices: number[] = [],
    indices: number[] = []
  const total = Array.from(groups.values()).reduce(
    (sum, g) => sum + Math.sqrt(g.indices.length),
    0,
  )
  for (const [finish, group] of groups) {
    const positions = new Float32Array(group.positions)
    const target =
      3 * Math.floor((budget * Math.sqrt(group.indices.length)) / total)
    const [faces] = MeshoptSimplifier.simplify(
      new Uint32Array(group.indices),
      positions,
      3,
      Math.min(target, group.indices.length),
      1,
      ['Permissive', 'Prune'],
    )
    const unique = new Map<string, number>()
    const corners = [new Vector3(), new Vector3(), new Vector3()]
    const normal = new Vector3(),
      cross = new Vector3(),
      delta = new Vector3()
    for (let i = 0; i < faces.length; i += 3) {
      for (let j = 0; j < 3; j++)
        corners[j]
          .fromArray(positions, 3 * faces[i + j])
          .multiplyScalar(12000)
          .round()
      cross
        .subVectors(corners[1], corners[0])
        .cross(delta.subVectors(corners[2], corners[0]))
      if (!cross.lengthSq()) continue
      cross.normalize()
      for (let j = 0; j < 3; j++) {
        normal.fromArray(group.normals, 3 * faces[i + j])
        if (normal.dot(cross) < 0.0001) normal.copy(cross)
        normal.normalize().multiplyScalar(32000).round()
        const values = [...corners[j].toArray(), ...normal.toArray()]
        if (values.some((n) => !Number.isFinite(n) || Math.abs(n) > 32767))
          throw new RangeError('Invalid STR1 vertex')
        const key = values.join(',')
        let id = unique.get(key)
        if (id === undefined) {
          id = vertices.length / 8
          unique.set(key, id)
          vertices.push(...values, finish, 255)
        }
        indices.push(id)
      }
    }
  }
  shade(vertices, indices)
  const data = new Uint8Array(8 + vertices.length * 2 + indices.length * 4)
  new Uint32Array(data.buffer, 0, 2).set([vertices.length / 8, indices.length])
  new Int16Array(data.buffer, 8, vertices.length).set(vertices)
  new Uint32Array(data.buffer, 8 + vertices.length * 2).set(indices)
  return { data, triangles: indices.length / 3 }
}

export async function createTrafficPacket(
  kind: Parameters<typeof buildTrafficCar>[0],
) {
  await MeshoptSimplifier.ready
  const car = buildTrafficCar(kind)
  try {
    // STR1 stores fixed calipers in the shell. Leave room for a turning rim.
    car.root.traverse((node) => {
      if (node.name.endsWith('Caliper')) node.position.x *= 0.5
    })
    car.root.updateMatrixWorld(true)
    const {
      frontRightKnuckle: front,
      rearRightKnuckle: rear,
      frontRightWheel: wheel,
    } = car.anchors
    const wheels = new Set(
      Object.values(car.anchors).filter(
        (anchor) =>
          anchor.name.endsWith('Wheel') && anchor.name !== 'steeringWheel',
      ),
    )
    const surfaces = collect(car.root, wheels)
    // Fit the delivery van to the traffic envelope above the belt line only.
    if (kind === 'van') {
      const belt = dimensions.van.belt
      const scale = (1.8 - belt) / (1.998 - belt)
      for (const { positions, normals } of surfaces.values()) {
        for (let i = 1; i < positions.length; i += 3)
          if (positions[i] > belt) {
            positions[i] = belt + (positions[i] - belt) * scale
            normals[i] /= scale
          }
      }
    }
    const body = packet(surfaces, 11900)
    const rim = packet(collect(wheel, new Set()), 990)
    if (body.triangles + 4 * rim.triangles > 16000)
      throw new RangeError('Traffic triangle budget exceeded')
    const out = new Uint8Array(28 + body.data.length + rim.data.length)
    out.set([83, 84, 82, 49])
    new Float32Array(out.buffer, 4, 6).set([
      rear.position.x,
      rear.position.y,
      front.position.y,
      rear.position.z,
      front.position.z,
      car.tail,
    ])
    out.set(body.data, 28)
    out.set(rim.data, 28 + body.data.length)
    return out
  } finally {
    car.dispose()
  }
}
