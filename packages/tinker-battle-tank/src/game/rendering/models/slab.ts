import { slab } from 'tinker-share/shaders/surfaces/slab'
import type { SurfaceMaps } from 'tinker-share/textures/share/texture'
import * as THREE from 'three'
import clamp from 'licia/clamp'

/**
 * Slab material with per-panel UV rotate / flip + tint (ironfrontier variety)
 * so long walls don't tile as one repeating stamp.
 */
export function createSlabMaterial(
  maps: SurfaceMaps,
  options: { color?: number } = {},
) {
  const material = new THREE.MeshStandardMaterial({
    map: maps.map,
    roughnessMap: maps.roughnessMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    color: options.color ?? 0xf7f4ee,
    roughness: 1,
    metalness: 0,
  })

  slab.apply(material)

  return material
}

/**
 * Rounded box with UVs in world units (ironfrontier `roundedBox`) so slab
 * panel seams stay a consistent size on long walls.
 */
export function createWorldUvRoundedBox(
  w: number,
  h: number,
  d: number,
  radius = 0.08,
  edgeSegs = 2,
) {
  const segs = 2 * edgeSegs + 1
  const geometry = new THREE.BoxGeometry(w, h, d, segs, segs, segs)
  const pos = geometry.attributes.position
  const nor = geometry.attributes.normal
  const uv = geometry.attributes.uv
  const half = [w / 2, h / 2, d / 2]
  const r = Math.min(radius, half[0] * 0.95, half[1] * 0.95, half[2] * 0.95)

  const remap = (val: number, hh: number) => {
    const k = ((val + hh) / (2 * hh)) * segs
    if (k <= edgeSegs) return -hh + (k / edgeSegs) * r
    if (k >= segs - edgeSegs)
      return hh - r + ((k - (segs - edgeSegs)) / edgeSegs) * r
    return -hh + r + (k - edgeSegs) * (2 * hh - 2 * r)
  }

  const v = new THREE.Vector3()
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (let i = 0; i < pos.count; i += 1) {
    v.set(
      remap(pos.getX(i), half[0]),
      remap(pos.getY(i), half[1]),
      remap(pos.getZ(i), half[2]),
    )
    const fx = nor.getX(i)
    const fy = nor.getY(i)
    const fz = nor.getZ(i)
    let uu: number
    let vv: number
    if (Math.abs(fx) > 0.5) {
      uu = fx > 0 ? -v.z : v.z
      vv = v.y
    } else if (Math.abs(fy) > 0.5) {
      uu = v.x
      vv = fy > 0 ? -v.z : v.z
    } else {
      uu = fz > 0 ? v.x : -v.x
      vv = v.y
    }
    uv.setXY(i, uu + 0.5, vv + 0.5)

    c.set(
      clamp(v.x, -half[0] + r, half[0] - r),
      clamp(v.y, -half[1] + r, half[1] - r),
      clamp(v.z, -half[2] + r, half[2] - r),
    )
    n.subVectors(v, c)
    if (n.lengthSq() > 1e-10) {
      n.normalize()
      v.copy(c).addScaledVector(n, r)
      nor.setXYZ(i, n.x, n.y, n.z)
    }
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
  return geometry
}
