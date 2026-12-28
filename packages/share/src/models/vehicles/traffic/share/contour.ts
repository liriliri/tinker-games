import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  Vector2,
  Vector3,
} from 'three'

interface Profile {
  length: number
  width: number
  clearance: number
  belt: number
}

interface Vertex {
  point: Vector3
  normal: Vector3
  uv?: Vector2
}

// Bend the shell and every attached part in the same coordinate system.
// Subdivide only long edges near the ends so grilles follow the bumper.
export function contourEnds(
  root: Group,
  profile: Profile,
  fixedTopology: Mesh[],
) {
  const half = profile.length / 2
  const radius = profile.width / 2
  const depth = 0.46
  const height = profile.belt - profile.clearance

  function offset(x: number, y: number, z: number) {
    const t = Math.min(1, Math.max(0, (Math.abs(z) - half + depth) / depth))
    const u = x / radius
    const v = Math.min(1, Math.max(0, (y - profile.clearance) / height))
    const sweep = (z < 0 ? 0.155 : 0.108) * u ** 2 + 0.028 * u ** 6
    const bumper = 0.034 * Math.exp(-(((v - 0.25) / 0.19) ** 2))
    const rake = (z < 0 ? 0.066 : 0.033) * v ** 3
    return Math.sign(z) * t * t * (3 - 2 * t) * (bumper - rake - sweep)
  }

  for (const mesh of root.children) {
    if (!(mesh instanceof Mesh)) continue
    const subdivide = !fixedTopology.includes(mesh)
    const source: BufferGeometry = mesh.geometry
    const { position, normal } = source.attributes
    const sourceUv = source.attributes.uv
    const materials = mesh.material
    const mappedVertices = new Set<number>()
    if (sourceUv && Array.isArray(materials)) {
      for (const { start, count, materialIndex } of source.groups) {
        const material = materials[materialIndex ?? 0]
        // Maps on alternate UV channels do not use the geometry's primary UV.
        if (!material || !('map' in material) || !material.map || material.map.channel !== 0)
          continue
        for (let i = start; i < start + count; i++)
          mappedVertices.add(source.index?.getX(i) ?? i)
      }
    }
    const mappedUv = !Array.isArray(materials) && 'map' in materials && materials.map
    const vertices: Vertex[] = []
    const offsets: number[] = []
    const indices: number[] = []
    const geometry = new BufferGeometry()
    const midpoints = new Map<string, number>()
    const positionIds = new Map<string, number>()
    const splitEdges = new Set<string>()
    const edgeKey = (a: number, b: number) =>
      a < b ? `${a}:${b}` : `${b}:${a}`

    function positionId(point: Vector3) {
      const key = `${point.x},${point.y},${point.z}`
      let id = positionIds.get(key)
      if (id === undefined) {
        id = positionIds.size
        positionIds.set(key, id)
      }
      return id
    }
    const vertexIds: number[] = []
    const sharedEdge = (a: number, b: number) =>
      edgeKey(vertexIds[a], vertexIds[b])
    for (let i = 0; i < position.count; i++) {
      const point = new Vector3().fromBufferAttribute(position, i)
      vertices.push({
        point,
        normal: new Vector3().fromBufferAttribute(normal, i),
        uv: sourceUv && (mappedUv || mappedVertices.has(i))
          ? new Vector2(sourceUv.getX(i), sourceUv.getY(i))
          : undefined,
      })
      offsets.push(offset(point.x, point.y, point.z))
      vertexIds.push(positionId(point))
    }
    // Skip nearly flat triangles. Bisect the longest edge to guarantee progress.
    function error(a: number, b: number) {
      const pa = vertices[a].point
      const pb = vertices[b].point
      if (pa.distanceToSquared(pb) < 0.095 ** 2) return 0
      const mid = offset(
        (pa.x + pb.x) / 2,
        (pa.y + pb.y) / 2,
        (pa.z + pb.z) / 2,
      )
      return Math.abs(mid - (offsets[a] + offsets[b]) / 2)
    }
    function triangle(a: number, b: number, c: number) {
      const p = vertices[a].point,
        q = vertices[b].point,
        r = vertices[c].point
      if (
        subdivide &&
        Math.max(Math.abs(p.z), Math.abs(q.z), Math.abs(r.z)) > half - depth
      ) {
        if (Math.max(error(a, b), error(b, c), error(c, a)) > 0.0015) {
          const ab = p.distanceToSquared(q),
            bc = q.distanceToSquared(r),
            ca = r.distanceToSquared(p)
          if (bc > ab && bc >= ca) split(b, c, a)
          else if (ca > ab && ca > bc) split(c, a, b)
          else split(a, b, c)
          return
        }
      }
      indices.push(a, b, c)
    }
    function midpoint(a: number, b: number) {
      const key = edgeKey(a, b)
      let mid = midpoints.get(key)
      if (mid === undefined) {
        mid = vertices.length
        midpoints.set(key, mid)
        const point = vertices[a].point.clone().add(vertices[b].point).multiplyScalar(0.5)
        const normal = vertices[a].normal.clone().add(vertices[b].normal).normalize()
        const uvA = vertices[a].uv
        const uvB = vertices[b].uv
        const uv = uvA && uvB ? uvA.clone().lerp(uvB, 0.5) : undefined
        vertices.push({ point, normal, uv })
        offsets.push(offset(point.x, point.y, point.z))
        vertexIds.push(positionId(point))
      }
      return mid
    }
    function split(a: number, b: number, c: number) {
      splitEdges.add(sharedEdge(a, b))
      const mid = midpoint(a, b)
      triangle(a, mid, c)
      triangle(mid, b, c)
    }

    // Propagate edge splits across adjacent faces, including duplicated
    // vertices at hard edges. Keep their separate normals at the midpoint.
    const conforming: number[] = []
    function conform(a: number, b: number, c: number) {
      if (splitEdges.has(sharedEdge(a, b))) {
        const mid = midpoint(a, b)
        conform(a, mid, c)
        conform(mid, b, c)
      } else if (splitEdges.has(sharedEdge(b, c))) {
        conform(b, c, a)
      } else if (splitEdges.has(sharedEdge(c, a))) {
        conform(c, a, b)
      } else {
        conforming.push(a, b, c)
      }
    }
    const groups = source.groups.length
      ? source.groups
      : [
          {
            start: 0,
            count: source.index?.count ?? position.count,
            materialIndex: 0,
          },
        ]
    const ends: number[] = []
    for (const group of groups) {
      const index = source.index?.array
      for (let i = group.start; i < group.start + group.count; i += 3)
        triangle(
          index?.[i] ?? i,
          index?.[i + 1] ?? i + 1,
          index?.[i + 2] ?? i + 2,
        )
      ends.push(indices.length)
    }
    let read = 0
    groups.forEach((group, i) => {
      const start = conforming.length
      for (; read < ends[i]; read += 3) {
        conform(indices[read], indices[read + 1], indices[read + 2])
      }
      geometry.addGroup(start, conforming.length - start, group.materialIndex)
    })
    const points = new Float32Array(vertices.length * 3)
    const normals = new Float32Array(points.length)
    const uv = new Float32Array(vertices.length * 2)
    vertices.forEach(({ point, normal, uv: mapped }, i) => {
      const { x, y, z } = point
      if (Math.abs(z) > half - depth) {
        // Transform smooth normals by the inverse transpose of the local bend.
        const step = 0.0005
        const dz = offsets[i]
        const slopeX = (offset(x + step, y, z) - dz) / step
        const slopeY = (offset(x, y + step, z) - dz) / step
        const slopeZ = (offset(x, y, z + step) - dz) / step
        normal.z /= 1 + slopeZ
        normal.x -= normal.z * slopeX
        normal.y -= normal.z * slopeY
        normal.normalize()
        point.z += dz
      }
      // Keep image UVs across the bend; project generic grain in local metres.
      uv[2 * i] = mapped?.x ?? (point.x + point.z * 0.78) / 0.158
      uv[2 * i + 1] = mapped?.y ?? (point.y - point.z * 0.62) / 0.158
      point.toArray(points, i * 3)
      normal.toArray(normals, i * 3)
    })
    geometry.setIndex(conforming)
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
    if (!subdivide) {
      for (const channel of ['uv1', 'uv2']) {
        const attribute = source.getAttribute(channel)
        if (attribute) geometry.setAttribute(channel, attribute)
      }
    }
    mesh.geometry = geometry
    source.dispose()
  }
  return offset
}
