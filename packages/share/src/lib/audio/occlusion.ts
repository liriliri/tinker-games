export interface Aabb {
  x0: number
  y0: number
  z0: number
  x1: number
  y1: number
  z1: number
}

interface Vec3Like {
  x: number
  y: number
  z: number
}

interface Matrix4Like {
  elements: ArrayLike<number>
}

interface BoundingBoxLike {
  min: Vec3Like
  max: Vec3Like
}

interface BufferGeometryLike {
  boundingBox?: BoundingBoxLike | null
  computeBoundingBox?: () => void
}

export interface OccluderMeshLike {
  geometry?: BufferGeometryLike | null
  matrixWorld: Matrix4Like
  updateWorldMatrix?: (updateParents: boolean, updateChildren: boolean) => void
}

export function segmentHitsBox(
  px: number,
  py: number,
  pz: number,
  qx: number,
  qy: number,
  qz: number,
  b: Aabb,
): boolean {
  let t0 = 0
  let t1 = 1
  const dx = qx - px
  const dy = qy - py
  const dz = qz - pz
  for (let axis = 0; axis < 3; axis++) {
    const p = axis === 0 ? px : axis === 1 ? py : pz
    const d = axis === 0 ? dx : axis === 1 ? dy : dz
    const lo = axis === 0 ? b.x0 : axis === 1 ? b.y0 : b.z0
    const hi = axis === 0 ? b.x1 : axis === 1 ? b.y1 : b.z1
    if (Math.abs(d) < 1e-6) {
      if (p < lo || p > hi) return false
      continue
    }
    let ta = (lo - p) / d
    let tb = (hi - p) / d
    if (ta > tb) {
      const s = ta
      ta = tb
      tb = s
    }
    if (ta > t0) t0 = ta
    if (tb < t1) t1 = tb
    if (t0 > t1) return false
  }
  return true
}

export function worldBox(mesh: OccluderMeshLike): Aabb | null {
  const g = mesh.geometry
  if (!g) return null
  if (!g.boundingBox) g.computeBoundingBox?.()
  const bb = g.boundingBox
  if (!bb) return null
  mesh.updateWorldMatrix?.(true, false)
  const e = mesh.matrixWorld.elements
  const b: Aabb = {
    x0: Infinity,
    y0: Infinity,
    z0: Infinity,
    x1: -Infinity,
    y1: -Infinity,
    z1: -Infinity,
  }
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? bb.max.x : bb.min.x
    const y = i & 2 ? bb.max.y : bb.min.y
    const z = i & 4 ? bb.max.z : bb.min.z
    const wx = e[0] * x + e[4] * y + e[8] * z + e[12]
    const wy = e[1] * x + e[5] * y + e[9] * z + e[13]
    const wz = e[2] * x + e[6] * y + e[10] * z + e[14]
    if (wx < b.x0) b.x0 = wx
    if (wx > b.x1) b.x1 = wx
    if (wy < b.y0) b.y0 = wy
    if (wy > b.y1) b.y1 = wy
    if (wz < b.z0) b.z0 = wz
    if (wz > b.z1) b.z1 = wz
  }
  return b
}
