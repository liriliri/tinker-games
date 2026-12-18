import * as T from 'three'
import { satin } from './scales'
const MATERIALS = new Map<number, T.MeshStandardMaterial>()
function paint(color: number) {
  if (!MATERIALS.has(color))
    MATERIALS.set(color, new T.MeshStandardMaterial({ color, roughness: 0.27 }))
  return MATERIALS.get(color)!
}
export function tube(
  parent: T.Object3D,
  color: number,
  r: number,
  points: T.Vector3[],
) {
  const curve = new T.CatmullRomCurve3(points)
  parent.add(new T.Mesh(new T.TubeGeometry(curve, 24, r, 8), paint(color)))
}
// All vertices around a ring share the same point on the profile curve.
export function ringSampler(curve: T.CatmullRomCurve3) {
  const point = new T.Vector3()
  let last = -1
  return (u: number) => {
    if (u !== last) {
      curve.getPoint(u, point)
      last = u
    }
    return point
  }
}

export function surface(
  segments: number,
  sides: number,
  vertex: (u: number, a: number) => [number, number, number, T.Color],
) {
  const count = (segments + 1) * sides
  const uv = new T.BufferAttribute(new Float32Array(count * 2), 2)
  const points = new T.BufferAttribute(new Float32Array(count * 3), 3)
  const colors = new T.BufferAttribute(new Float32Array(count * 3), 3)
  const Index = count > 65535 ? Uint32Array : Uint16Array
  const indices = new T.BufferAttribute(new Index(segments * sides * 6), 1)
  for (let i = 0; i <= segments; i++) {
    const u = i / segments
    for (let j = 0; j < sides; j++) {
      const angle = (j * 2 * Math.PI) / sides
      const [x, y, z, c] = vertex(u, angle)
      const k = i * sides + j
      uv.setXY(k, u, 0.5 + 0.49 * Math.cos(angle))
      points.setXYZ(k, x, y, z)
      colors.setXYZ(k, c.r, c.g, c.b)
      if (i) {
        const a = k - sides,
          b = (i - 1) * sides + ((j + 1) % sides)
        indices.setXYZ(a * 6, a, b, k)
        indices.setXYZ(a * 6 + 3, b, b + sides, k)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('position', points)
  geometry.setAttribute('color', colors)
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

// Closed tapered elliptical sections follow the swept fin's center line.
export function blade(
  parent: T.Object3D,
  color: number,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  width: number,
) {
  const length = Math.hypot(dx, dy)
  const base = new T.Color(color)
  const warm = new T.Color(0xffe7a4)
  const tint = new T.Color()
  const geo = surface(36, 36, (u, a) => {
    const edge = Math.sin(Math.PI * u) ** 0.51
    const cross = width * edge * (0.46 + u * 1.03) * Math.cos(a)
    tint.copy(base).lerp(warm, 0.12 * u + 0.53 * u ** 6)
    tint.multiplyScalar(
      0.94 + 0.06 * Math.cos((28 * cross) / (width * (u + 0.45))),
    )
    return [
      dx * u - (dy * cross) / length,
      dy * u + (dx * cross) / length,
      Math.sin(a) * edge * width * 0.26,
      tint,
    ]
  })
  const fin = new T.Mesh(geo, satin)
  fin.position.set(x, y, z)
  parent.add(fin)
}
export function bisect(
  from: number,
  to: number,
  inside: (t: number) => boolean,
) {
  let lo = from,
    hi = to
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2
    if (inside(mid)) lo = mid
    else hi = mid
  }
  return { lo, hi }
}
