import * as THREE from 'three'
import { mergeGeometries } from '../../../../lib/models/geometry'
import { lerp } from '../../../../lib/math'

function remapUV(
  geo: THREE.BufferGeometry,
  u0: number,
  u1: number,
  flip = false,
): THREE.BufferGeometry {
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i)
    uv.setX(i, flip ? lerp(u1, u0, u) : lerp(u0, u1, u))
  }
  uv.needsUpdate = true
  return geo
}

/**
 * A subdivided plane whose base sits on y = 0, bowed gently outward and
 * rounded at the top so its normals fan toward the sky like a real bush/crown
 * rather than lighting as a flat cardboard sheet.
 */
function curvedCard(
  width: number,
  height: number,
  bow: number,
  dome: number,
  segX = 3,
  segY = 2,
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, height, segX, segY)
  const pos = g.attributes.position
  const nrm = g.attributes.normal
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const tx = width > 0 ? x / (width * 0.5) : 0 // -1..1
    const ty = height > 0 ? (y + height * 0.5) / height : 0 // 0..1
    // Arch backward toward the edges and curve slightly forward at mid-height
    const z = (1 - tx * tx) * bow * Math.sin(ty * Math.PI * 0.85) - (tx * tx) * bow * 0.35
    // Tuck top corners gently inward so the card feels billowy
    const yArch = y + height * 0.5 - tx * tx * dome * ty
    pos.setXYZ(i, x * (1 - ty * ty * 0.08), Math.max(0, yArch), z)
    // Soft spherical-ish foliage normal biased upward so sun lights the crown naturally
    const nx = tx * 0.32
    const ny = 0.25 + ty * 0.65
    const nz = 0.62 - ty * 0.15
    const len = Math.hypot(nx, ny, nz) || 1
    nrm.setXYZ(i, nx / len, ny / len, nz / len)
  }
  pos.needsUpdate = true
  nrm.needsUpdate = true
  return g
}

/** Volumetric distant bush cluster: overlapping curved mounds. */
export function bushClumpGeometry(
  width: number,
  height: number,
  depth: number,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const mounds = [
    { x: 0, z: 0, w: width * 0.66, h: height, d: depth * 0.85, yaw: 0.08, u0: 0.05, u1: 0.72 },
    { x: -width * 0.28, z: depth * 0.14, w: width * 0.44, h: height * 0.82, d: depth * 0.72, yaw: -0.22, u0: 0.28, u1: 0.95 },
    { x: width * 0.27, z: -depth * 0.12, w: width * 0.46, h: height * 0.76, d: depth * 0.68, yaw: 0.28, u0: 0.08, u1: 0.78 },
  ]
  for (let m = 0; m < mounds.length; m++) {
    const md = mounds[m]
    for (let k = 0; k < 3; k++) {
      const ang = md.yaw + (k * Math.PI) / 3
      const cw = k === 0 ? md.w : lerp(md.w, md.d, 0.45)
      const card = remapUV(
        curvedCard(cw, md.h * (k === 0 ? 1 : 0.92), cw * 0.14, md.h * 0.16, 3, 2),
        md.u0,
        md.u1,
        (m + k) % 2 === 1,
      )
      card.rotateY(ang)
      card.translate(md.x, 0, md.z)
      parts.push(card)
    }
  }
  return mergeGeometries(parts)
}

/** Volumetric distant hedgerow segment: thick twin curved walls and staggered cross baffles. */
export function hedgerowGeometry(
  length: number,
  height: number,
  depth: number,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const halfD = depth * 0.32

  // Front and back undulating foliage faces give real thickness from oblique views.
  for (const side of [-1, 1]) {
    const wall = curvedCard(length, height, depth * 0.16, height * 0.1, 4, 2)
    const pos = wall.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const t = x / (length * 0.5)
      const wave = Math.sin(t * Math.PI * 1.35 + side * 1.1) * depth * 0.12
      pos.setZ(i, pos.getZ(i) + wave)
    }
    pos.needsUpdate = true
    remapUV(wall, 0.0, 1.0, side < 0)
    if (side < 0) wall.rotateY(Math.PI)
    wall.translate(0, 0, side * halfD)
    parts.push(wall)
  }

  // Staggered cross-baffles break up the silhouette and stop end-on views from looking hollow.
  const baffles = 4
  for (let i = 0; i < baffles; i++) {
    const frac = (i + 0.5) / baffles - 0.5
    const x = frac * length * 0.86
    const h = height * (0.86 + ((i % 2) * 0.12))
    const w = depth * (0.98 + ((i === 1 || i === 2) ? 0.14 : 0))
    const b = remapUV(
      curvedCard(w, h, w * 0.14, h * 0.14, 2, 2),
      0.1 + (i % 2) * 0.18,
      0.7 + (i % 2) * 0.18,
      i % 2 === 1,
    )
    b.rotateY(Math.PI / 2 + (i % 2 ? 0.24 : -0.22))
    b.translate(x, 0, 0)
    parts.push(b)
  }

  return mergeGeometries(parts)
}

/** Volumetric distant woodland grove mass: staggered curved canopy curtains. */
export function woodlandMassGeometry(
  w: number,
  h: number,
  variant: number,
): THREE.BufferGeometry {
  const v = ((variant % 6) + 6) % 6
  const u0 = [0.0, 0.22, 0.42, 0.1, 0.3, 0.04][v]
  const u1 = Math.min(1, u0 + [0.46, 0.52, 0.54, 0.6, 0.42, 0.58][v])
  const hs = [1.0, 0.9, 1.1, 0.95, 1.18, 0.84][v]
  const bend = [0.34, 0.24, 0.42, 0.28, 0.2, 0.38][v]
  const flip = (v & 1) === 1
  const parts: THREE.BufferGeometry[] = []

  const layers = [
    { x: 0, z: 0, cw: w * 0.82, ch: h * hs * 1.0, yaw: 0, bow: w * 0.08, f: flip },
    { x: -w * 0.38, z: w * 0.06, cw: w * 0.64, ch: h * hs * 0.88, yaw: bend, bow: w * 0.07, f: !flip },
    { x: w * 0.38, z: w * 0.05, cw: w * 0.64, ch: h * hs * 0.85, yaw: -bend, bow: w * 0.07, f: flip },
    { x: -w * 0.18, z: -w * 0.14, cw: w * 0.72, ch: h * hs * 1.08, yaw: -bend * 0.45, bow: w * 0.09, f: !flip },
    { x: w * 0.2, z: -w * 0.15, cw: w * 0.68, ch: h * hs * 0.96, yaw: bend * 0.5, bow: w * 0.08, f: flip },
  ]
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]
    const g = remapUV(
      curvedCard(l.cw, l.ch, l.bow, l.ch * 0.15, 4, 2),
      u0,
      u1,
      l.f,
    )
    g.rotateY(l.yaw)
    g.translate(l.x, 0, l.z)
    parts.push(g)
  }

  return mergeGeometries(parts)
}

export function crossedCardGeometry(
  width: number,
  height: number,
  sideWidth = width,
  sideHeight = height,
): THREE.BufferGeometry {
  const front = new THREE.PlaneGeometry(width, height).translate(
    0,
    height / 2,
    0,
  )
  const side = new THREE.PlaneGeometry(sideWidth, sideHeight)
    .translate(0, sideHeight / 2, 0)
    .rotateY(Math.PI / 2)
  return mergeGeometries([front, side])
}
