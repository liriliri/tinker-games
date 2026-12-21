import { canvas2d } from '../../../../../textures/share/canvas'
import { assets } from '../assets'
import { mergeGeometries } from '../../../../../lib/three/geometry'
import { clamp, lerp, smoothstep } from '../../../../../lib/math'
import { hashSeed, makeRng } from '../../../../../textures/share/noise'
import {
  HALF_PROFILE,
  PROFILE,
  RIM_RADIUS,
  V_BAND_A,
  V_BAND_B,
  profileAtV,
} from './tyre'
import * as THREE from 'three'
import type { DetailLevel } from '../types'

const TYRE_SEGMENTS = { high: 72, medium: 40, low: 12 }

// Keep the original rings at the bead, color band, and tread edge.
const LOW_PROFILE_RINGS = [0, 3, 4, 5, 6, 10, 14, 18, 22, 23, 24, 25, 28]

export function buildTyreGeometry(
  halfWidth: number,
  detail: DetailLevel,
): THREE.BufferGeometry {
  const low = detail === 'low'
  const rings = low ? LOW_PROFILE_RINGS.map((i) => PROFILE[i]) : PROFILE
  const pts = rings.map(([r, a]) => new THREE.Vector2(r, a * halfWidth))
  const g = new THREE.LatheGeometry(pts, TYRE_SEGMENTS[detail])

  if (low) {
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) {
      uv.setY(i, LOW_PROFILE_RINGS[i % rings.length] / (PROFILE.length - 1))
    }
  }
  g.rotateZ(-Math.PI / 2)
  g.computeVertexNormals()
  return g
}

export function mirrorU(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.clone()
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))
  uv.needsUpdate = true
  return g
}

export function buildBandGeometry(
  halfWidth: number,
  detail: DetailLevel,
): THREE.BufferGeometry {
  const high = detail === 'high'
  const pts = []
  const start = V_BAND_A - 0.004
  const end = V_BAND_B + 0.004
  const samples = high
    ? Array.from({ length: 7 }, (_, i) => lerp(start, end, i / 6))
    : [start, 23 / (PROFILE.length - 1), end]
  for (const v of samples) {
    const [r, aF] = profileAtV(v)
    const [r1, aF1] = profileAtV(Math.min(1, v + 0.01))
    const [r0, aF0] = profileAtV(Math.max(0, v - 0.01))
    const dr = r1 - r0,
      da = (aF1 - aF0) * halfWidth
    const len = Math.hypot(dr, da) || 1
    const nr = da / len,
      na = -dr / len
    pts.push(new THREE.Vector2(r + nr * 0.0018, aF * halfWidth + na * 0.0018))
  }
  const g = new THREE.LatheGeometry(pts, TYRE_SEGMENTS[detail])
  g.rotateZ(-Math.PI / 2)
  g.computeVertexNormals()
  return g
}

export function circlePoly(
  r: number,
  n: number,
  cx = 0,
  cy = 0,
  cw = false,
): THREE.Vector2[] {
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = (cw ? -1 : 1) * (i / n) * Math.PI * 2
    pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r))
  }
  return pts
}

function bladeSlot(
  r0: number,
  r1: number,
  aMid: number,
  halfW: number,
  twist: number,
  seg = 8,
): THREE.Vector2[] {
  const pts = []
  for (let i = 0; i <= seg; i++) {
    const t = i / seg,
      r = lerp(r0, r1, t),
      a = aMid + twist * t + halfW
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r))
  }
  for (let i = seg; i >= 0; i--) {
    const t = i / seg,
      r = lerp(r0, r1, t),
      a = aMid + twist * t - halfW
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r))
  }
  return pts
}

export const coverPlaneX = (halfWidth: number): number => halfWidth * 0.8

export const COVER_OUTER = RIM_RADIUS - 0.02
const COVER_HUB_HOLE = 0.04
const COVER_DISH = 0.016
const COVER_LIP = 0.0015
const COVER_SLOTS = 12
const COVER_SLOT_R0 = COVER_OUTER * 0.66
const COVER_SLOT_R1 = COVER_OUTER * 0.858
const COVER_SLOT_HALF = 0.074
const COVER_SLOT_TWIST = 0.115

function coverDish(r: number): number {
  const t = clamp(r / COVER_OUTER, 0, 1)
  return (
    -COVER_DISH * (1 - Math.pow(t, 1.9)) + COVER_LIP * smoothstep(0.9, 1.0, t)
  )
}

const COVER_NORMAL_CURVE = 2.2

function coverDishSlope(r: number): number {
  return (coverDish(r + 1e-4) - coverDish(r - 1e-4)) / 2e-4
}

function dishRadially(
  g: THREE.BufferGeometry,
  bias: number,
): THREE.BufferGeometry {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    p.setX(i, p.getX(i) + bias + coverDish(Math.hypot(p.getY(i), p.getZ(i))))
  }
  p.needsUpdate = true
  g.computeVertexNormals()

  const n = g.attributes.normal
  const lids = g.groups.find((gr) => gr.materialIndex === 0) ?? {
    start: 0,
    count: p.count,
  }
  for (let i = lids.start; i < lids.start + lids.count; i++) {
    const y = p.getY(i),
      z = p.getZ(i)
    const r = Math.hypot(y, z)
    if (r < 1e-5) continue
    const s = n.getX(i) < 0 ? -1 : 1
    const k = -coverDishSlope(r) * COVER_NORMAL_CURVE
    const inv = s / Math.hypot(1, k)
    n.setXYZ(i, inv, inv * k * (y / r), inv * k * (z / r))
  }
  n.needsUpdate = true
  return g
}

export const COVER_ROUGH_GLSL = `
  {
    float r = vCoverR;
    float turn = sin(vCoverA * 190.0) * 0.5 + 0.5;
    float dust = smoothstep(0.30, 0.98, r)
      * (0.5 + 0.25 * sin(vCoverA * 11.0 + r * 26.0) + 0.25 * sin(vCoverA * 23.0 - r * 41.0));
    float bolts = smoothstep(0.034, 0.0, abs(r - 0.385))
                * smoothstep(0.62, 1.0, abs(sin(vCoverA * 3.0)));
    roughnessFactor = clamp(roughnessFactor
      + turn * 0.042 * smoothstep(0.25, 1.0, r)
      + dust * 0.085
      - bolts * 0.10, 0.03, 1.0);
  }
`

export const COVER_SHADE_GLSL = `
  {
    float r = vCoverR;
    float dust = smoothstep(0.36, 1.00, r)
      * (0.5 + 0.25 * sin(vCoverA * 11.0 + r * 26.0) + 0.25 * sin(vCoverA * 23.0 - r * 41.0));
    diffuseColor.rgb = mix(diffuseColor.rgb,
      vec3(dot(diffuseColor.rgb, vec3(0.35, 0.42, 0.23))) * 1.30 + vec3(0.006, 0.005, 0.004),
      dust * 0.10);
    float well = smoothstep(0.00, 0.40, r);
    float flange = 1.0 - 0.22 * smoothstep(0.90, 1.04, r);
    float k = mix(0.74, 1.0, well) * flange;
    diffuseColor.rgb *= vec3(k, k * mix(1.05, 1.0, well), k * mix(1.18, 1.0, well));
  }
`

export function buildRimBarrelGeometry(
  halfWidth: number,
): THREE.BufferGeometry {
  const parts = []
  const w = halfWidth * HALF_PROFILE[0][1] * -1

  const barrel = new THREE.CylinderGeometry(
    RIM_RADIUS - 0.005,
    RIM_RADIUS - 0.005,
    w * 2,
    48,
    1,
    true,
  )
  barrel.rotateZ(-Math.PI / 2)
  parts.push(barrel)

  for (const s of [1, -1]) {
    const lip = new THREE.TorusGeometry(RIM_RADIUS - 0.006, 0.0125, 8, 48)
    lip.rotateY(Math.PI / 2)
    lip.translate(s * w, 0, 0)
    parts.push(lip)
  }

  const hub = new THREE.CylinderGeometry(0.06, 0.052, 0.075, 20)
  hub.rotateZ(-Math.PI / 2)
  hub.translate(coverPlaneX(halfWidth) - 0.055, 0, 0)
  parts.push(hub)
  parts.push(buildBrakeBellGeometry())

  return mergeGeometries(parts)
}

export function buildLowRimGeometry(halfWidth: number): THREE.BufferGeometry {
  const bead = -halfWidth * HALF_PROFILE[0][1]
  const lip = coverPlaneX(halfWidth) + coverDish(COVER_OUTER) + 0.01
  const profile = [
    [0, -bead],
    [RIM_RADIUS, -bead],
    [RIM_RADIUS, bead],
    [COVER_OUTER, lip],
    [0.055, coverPlaneX(halfWidth) + coverDish(0.055) + 0.01],
    [0, coverPlaneX(halfWidth) + coverDish(0) + 0.02],
  ].map(([radius, offset]) => new THREE.Vector2(radius, offset))
  return new THREE.LatheGeometry(profile, TYRE_SEGMENTS.low).rotateZ(
    -Math.PI / 2,
  )
}

export function buildRimFlangeGeometry(
  halfWidth: number,
): THREE.BufferGeometry {
  const plane = coverPlaneX(halfWidth)
  const lip = plane + coverDish(COVER_OUTER) + 0.01
  const bead = halfWidth * 0.93
  const parts = []

  const rise = Math.max(0.0035, Math.min(0.009, bead - lip - 0.001))
  const cone = new THREE.CylinderGeometry(
    RIM_RADIUS - 0.002,
    COVER_OUTER - 0.001,
    rise,
    96,
    1,
    true,
  )
  cone.rotateZ(-Math.PI / 2)
  cone.translate(lip + rise / 2, 0, 0)
  parts.push(cone)

  return mergeGeometries(parts)
}

export function buildWheelCoverGeometry(
  halfWidth: number,
): THREE.BufferGeometry {
  const plane = coverPlaneX(halfWidth)
  const DEPTH = 0.01
  const parts = []
  const pitch = (Math.PI * 2) / COVER_SLOTS

  const shape = new THREE.Shape(circlePoly(COVER_OUTER, 96))
  shape.holes.push(new THREE.Path(circlePoly(COVER_HUB_HOLE, 20, 0, 0, true)))
  for (let i = 0; i < COVER_SLOTS; i++) {
    shape.holes.push(
      new THREE.Path(
        bladeSlot(
          COVER_SLOT_R0,
          COVER_SLOT_R1,
          i * pitch,
          COVER_SLOT_HALF,
          COVER_SLOT_TWIST,
          6,
        ),
      ),
    )
  }
  const face = new THREE.ExtrudeGeometry(shape, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.0016,
    bevelSize: 0.002,
    bevelSegments: 1,
    curveSegments: 2,
  })
  face.rotateY(Math.PI / 2)
  parts.push(dishRadially(face, plane))

  const SKIRT = 0.021
  const skirt = new THREE.CylinderGeometry(
    COVER_OUTER,
    COVER_OUTER - 0.0035,
    SKIRT,
    96,
    1,
    true,
  )
  skirt.rotateZ(-Math.PI / 2)
  skirt.translate(plane + coverDish(COVER_OUTER) + DEPTH - SKIRT / 2, 0, 0)
  parts.push(skirt)

  for (let i = 0; i < COVER_SLOTS; i++) {
    const aMid = i * pitch + pitch / 2 + COVER_SLOT_TWIST * 0.5
    const fin = new THREE.ExtrudeGeometry(
      new THREE.Shape(
        bladeSlot(
          COVER_SLOT_R0 - 0.002,
          COVER_SLOT_R1 + 0.006,
          aMid,
          0.046,
          COVER_SLOT_TWIST,
          6,
        ),
      ),
      {
        depth: 0.0016,
        bevelEnabled: true,
        bevelThickness: 0.0011,
        bevelSize: 0.0038,
        bevelSegments: 2,
        curveSegments: 2,
      },
    )
    fin.rotateY(Math.PI / 2)
    parts.push(dishRadially(fin, plane + DEPTH - 0.0008))
  }

  const capX = plane + coverDish(0.03) + DEPTH

  const collar = new THREE.CylinderGeometry(0.0555, 0.058, 0.0055, 32)
  collar.rotateZ(-Math.PI / 2)
  collar.translate(capX - 0.0002, 0, 0)
  parts.push(collar)

  const SOCKET_R = 0.0435,
    SOCKET_DEPTH = 0.0068
  const wall = new THREE.CylinderGeometry(
    SOCKET_R,
    SOCKET_R - 0.0055,
    SOCKET_DEPTH,
    32,
    1,
    true,
  )
  wall.rotateZ(-Math.PI / 2)
  wall.translate(capX + 0.0028 - SOCKET_DEPTH / 2, 0, 0)
  parts.push(wall)

  const land = new THREE.RingGeometry(SOCKET_R, 0.0555, 32, 1)
  land.rotateY(Math.PI / 2)
  land.translate(capX + 0.0028, 0, 0)
  parts.push(land)

  return mergeGeometries(parts)
}

export function buildWheelNutGeometry(halfWidth: number): THREE.BufferGeometry {
  const parts = []
  const plane = coverPlaneX(halfWidth)

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26
    const r = 0.08
    const b = new THREE.CylinderGeometry(0.004, 0.004, 0.0055, 6)
    b.rotateZ(-Math.PI / 2)
    b.translate(plane + coverDish(r) + 0.0095, Math.cos(a) * r, Math.sin(a) * r)
    parts.push(b)
  }

  const capX = plane + coverDish(0.03) + 0.01
  const NUT_R = 0.0345
  const nut = new THREE.CylinderGeometry(NUT_R, NUT_R * 0.97, 0.02, 6)
  nut.rotateZ(-Math.PI / 2)
  nut.rotateX(0.26)
  nut.translate(capX - 0.006, 0, 0)
  parts.push(nut)

  const clip = new THREE.TorusGeometry(
    NUT_R * 0.8,
    0.0022,
    6,
    28,
    Math.PI * 1.62,
  )
  clip.rotateY(Math.PI / 2)
  clip.translate(capX + 0.0038, 0, 0)
  parts.push(clip)

  return mergeGeometries(parts)
}

export function buildMarbleGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1)
  const rng = makeRng(hashSeed('wheels/marble'))
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const k = 0.72 + rng() * 0.55
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.8, pos.getZ(i) * k)
  }
  g.computeVertexNormals()
  return g
}

export function blurTexture(): THREE.Texture {
  return assets.texture('wheels/blur', () => {
    const N = 256,
      R = N / 2
    const { c, x } = canvas2d(N, N)
    x.clearRect(0, 0, N, N)
    const rings: [number, number, string][] = [
      [0.0, 0.2, 'rgba(150,152,158,0.00)'],
      [0.2, 0.3, 'rgba(120,122,130,0.55)'],
      [0.3, 0.36, 'rgba(60,62,68,0.75)'],
      [0.36, 0.76, 'rgba(96,98,106,0.62)'],
      [0.76, 0.92, 'rgba(150,153,160,0.80)'],
      [0.92, 0.99, 'rgba(190,193,200,0.92)'],
    ]
    for (const [a, b, col] of rings) {
      x.fillStyle = col
      x.beginPath()
      x.arc(R, R, b * R, 0, Math.PI * 2)
      x.arc(R, R, a * R, 0, Math.PI * 2, true)
      x.fill()
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  })
}

function buildBrakeBellGeometry(): THREE.BufferGeometry {
  const parts = []
  const bell = new THREE.CylinderGeometry(0.058, 0.066, 0.06, 20, 1, true)
  bell.rotateZ(-Math.PI / 2)
  bell.translate(-0.03, 0, 0)
  parts.push(bell)
  const web = new THREE.RingGeometry(0.062, 0.101, 24, 1)
  web.rotateY(Math.PI / 2)
  parts.push(web)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2
    const peg = new THREE.BoxGeometry(0.03, 0.018, 0.014)
    peg.translate(0, 0.104, 0)
    peg.rotateX(a)
    parts.push(peg)
  }
  return mergeGeometries(parts)
}
