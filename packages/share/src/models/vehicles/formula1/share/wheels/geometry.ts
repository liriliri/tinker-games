import { canvas2d } from '../../../../../lib/textures/canvas'
import { assets } from '../assets'
import { mergeGeometries } from '../../../../../lib/models/geometry'
import { clamp, lerp, smoothstep } from '../../../../../lib/math'
import { hashSeed, makeRng } from '../../../../../lib/textures/noise'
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

const TYRE_SEGMENTS = { high: 36, medium: 24, low: 12 }

// Keep the original rings at the bead, color band, and tread edge.
const LOW_PROFILE_RINGS = [0, 3, 6, 10, 18, 22, 25, 28]

export function buildTyreGeometry(
  halfWidth: number,
  detail: DetailLevel,
  segments = TYRE_SEGMENTS[detail],
): THREE.BufferGeometry {
  const low = detail === 'low'
  const rings = low ? LOW_PROFILE_RINGS.map((i) => PROFILE[i]) : PROFILE
  const pts = rings.map(([r, a]) => new THREE.Vector2(r, a * halfWidth))
  const g = new THREE.LatheGeometry(pts, segments)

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
  const pts = []
  const start = V_BAND_A - 0.004
  const end = V_BAND_B + 0.004
  const samples =
    detail === 'low'
      ? [start, end]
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
  high = true,
): THREE.BufferGeometry {
  const parts = []
  const w = halfWidth * HALF_PROFILE[0][1] * -1
  const seg = high ? 24 : 20

  const barrel = new THREE.CylinderGeometry(
    RIM_RADIUS - 0.005,
    RIM_RADIUS - 0.005,
    w * 2,
    seg,
    1,
    true,
  )
  barrel.rotateZ(-Math.PI / 2)
  parts.push(barrel)

  for (const s of [1, -1]) {
    const lip = new THREE.TorusGeometry(
      RIM_RADIUS - 0.006,
      0.0125,
      high ? 6 : 5,
      seg,
    )
    lip.rotateY(Math.PI / 2)
    lip.translate(s * w, 0, 0)
    parts.push(lip)
  }

  const hub = new THREE.CylinderGeometry(0.06, 0.052, 0.075, 12)
  hub.rotateZ(-Math.PI / 2)
  hub.translate(coverPlaneX(halfWidth) - 0.055, 0, 0)
  parts.push(hub)
  parts.push(buildBrakeBellGeometry())

  return mergeGeometries(parts)
}

export function buildLowRimGeometry(halfWidth: number): THREE.BufferGeometry {
  const bead = -halfWidth * HALF_PROFILE[0][1]
  // The tyre hides the barrel. Close both beads with flat covers.
  return mergeGeometries(
    [-1, 1].map((side) =>
      new THREE.CircleGeometry(RIM_RADIUS, TYRE_SEGMENTS.low)
        .rotateY((side * Math.PI) / 2)
        .translate(side * bead, 0, 0),
    ),
  )
}

export function buildRimFlangeGeometry(
  halfWidth: number,
  high = true,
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
    high ? 48 : 36,
    1,
    true,
  )
  cone.rotateZ(-Math.PI / 2)
  cone.translate(lip + rise / 2, 0, 0)
  parts.push(cone)

  return mergeGeometries(parts)
}

function pushQuad(
  pos: number[],
  nrm: number[],
  uv: number[],
  idx: number[],
  a: [number, number, number],
  b: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
  na: [number, number, number],
  nb: [number, number, number],
  nc: [number, number, number],
  nd: [number, number, number],
  ua: [number, number],
  ub: [number, number],
  uc: [number, number],
  ud: [number, number],
) {
  const base = pos.length / 3
  pos.push(...a, ...b, ...c, ...d)
  nrm.push(...na, ...nb, ...nc, ...nd)
  uv.push(...ua, ...ub, ...uc, ...ud)
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

function dishPoint(
  r: number,
  a: number,
  xOffset: number,
): [number, number, number] {
  return [xOffset + coverDish(r), Math.cos(a) * r, Math.sin(a) * r]
}

function dishNormal(
  r: number,
  a: number,
  sign: 1 | -1,
): [number, number, number] {
  const k = -coverDishSlope(r) * COVER_NORMAL_CURVE
  const inv = sign / Math.hypot(1, k)
  return [inv, inv * k * Math.cos(a), inv * k * Math.sin(a)]
}

function buildCoverMeshGeometry(
  plane: number,
  depth: number,
  high: boolean,
): THREE.BufferGeometry {
  const pos: number[] = []
  const nrm: number[] = []
  const uv: number[] = []
  const idx: number[] = []

  const pitch = (Math.PI * 2) / COVER_SLOTS
  const slotSeg = high ? 3 : 2
  const spokeCols = high ? 2 : 1
  const slotCols = high ? 2 : 1
  const xBack = plane
  const xFront = plane + depth

  const addDiscQuad = (
    r0: number,
    a0: number,
    r1: number,
    a1: number,
    a2: number,
    a3: number,
  ) => {
    const u = (r: number, a: number): [number, number] => [
      Math.cos(a) * r,
      Math.sin(a) * r,
    ]
    // Front (+X)
    pushQuad(
      pos,
      nrm,
      uv,
      idx,
      dishPoint(r0, a0, xFront),
      dishPoint(r1, a1, xFront),
      dishPoint(r1, a2, xFront),
      dishPoint(r0, a3, xFront),
      dishNormal(r0, a0, 1),
      dishNormal(r1, a1, 1),
      dishNormal(r1, a2, 1),
      dishNormal(r0, a3, 1),
      u(r0, a0),
      u(r1, a1),
      u(r1, a2),
      u(r0, a3),
    )
    // Back (-X)
    pushQuad(
      pos,
      nrm,
      uv,
      idx,
      dishPoint(r0, a0, xBack),
      dishPoint(r0, a3, xBack),
      dishPoint(r1, a2, xBack),
      dishPoint(r1, a1, xBack),
      dishNormal(r0, a0, -1),
      dishNormal(r0, a3, -1),
      dishNormal(r1, a2, -1),
      dishNormal(r1, a1, -1),
      u(r0, a0),
      u(r0, a3),
      u(r1, a2),
      u(r1, a1),
    )
  }

  const addWallQuad = (
    r0: number,
    a0: number,
    r1: number,
    a1: number,
    inward: boolean,
  ) => {
    const p0f = dishPoint(r0, a0, xFront)
    const p1f = dishPoint(r1, a1, xFront)
    const p1b = dishPoint(r1, a1, xBack)
    const p0b = dishPoint(r0, a0, xBack)
    const dy = p1f[1] - p0f[1]
    const dz = p1f[2] - p0f[2]
    const len = Math.hypot(dy, dz) || 1
    const s = inward ? 1 : -1
    const wn: [number, number, number] = [0, (-dz / len) * s, (dy / len) * s]
    if (inward) {
      pushQuad(
        pos,
        nrm,
        uv,
        idx,
        p0f,
        p0b,
        p1b,
        p1f,
        wn,
        wn,
        wn,
        wn,
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
      )
    } else {
      pushQuad(
        pos,
        nrm,
        uv,
        idx,
        p0f,
        p1f,
        p1b,
        p0b,
        wn,
        wn,
        wn,
        wn,
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      )
    }
  }

  // Exact angular coordinates within one sector, relative to the slot centre.
  const sectorAngles = (twist: number) => {
    const slot: number[] = []
    for (let k = 0; k <= slotCols; k++) {
      slot.push(lerp(-COVER_SLOT_HALF, COVER_SLOT_HALF, k / slotCols) + twist)
    }
    const spoke: number[] = []
    for (let k = 0; k <= spokeCols; k++) {
      spoke.push(
        lerp(COVER_SLOT_HALF, pitch - COVER_SLOT_HALF, k / spokeCols) + twist,
      )
    }
    return { slot, spoke }
  }

  const base0 = sectorAngles(0)
  const base1 = sectorAngles(COVER_SLOT_TWIST)

  for (let i = 0; i < COVER_SLOTS; i++) {
    const aBase = i * pitch

    // 1. Inner annulus (radial quads aligned to slot & spoke boundaries)
    for (let k = 0; k < slotCols; k++) {
      addDiscQuad(
        COVER_HUB_HOLE,
        aBase + base0.slot[k],
        COVER_SLOT_R0,
        aBase + base0.slot[k],
        aBase + base0.slot[k + 1],
        aBase + base0.slot[k + 1],
      )
    }
    for (let k = 0; k < spokeCols; k++) {
      addDiscQuad(
        COVER_HUB_HOLE,
        aBase + base0.spoke[k],
        COVER_SLOT_R0,
        aBase + base0.spoke[k],
        aBase + base0.spoke[k + 1],
        aBase + base0.spoke[k + 1],
      )
    }

    // 2. Outer annulus (shifted by COVER_SLOT_TWIST to stay T-junction free)
    for (let k = 0; k < slotCols; k++) {
      addDiscQuad(
        COVER_SLOT_R1,
        aBase + base1.slot[k],
        COVER_OUTER,
        aBase + base1.slot[k],
        aBase + base1.slot[k + 1],
        aBase + base1.slot[k + 1],
      )
    }
    for (let k = 0; k < spokeCols; k++) {
      addDiscQuad(
        COVER_SLOT_R1,
        aBase + base1.spoke[k],
        COVER_OUTER,
        aBase + base1.spoke[k],
        aBase + base1.spoke[k + 1],
        aBase + base1.spoke[k + 1],
      )
    }

    // 3. Solid spoke band between slots
    for (let s = 0; s < slotSeg; s++) {
      const t0 = s / slotSeg
      const t1 = (s + 1) / slotSeg
      const r0 = lerp(COVER_SLOT_R0, COVER_SLOT_R1, t0)
      const r1 = lerp(COVER_SLOT_R0, COVER_SLOT_R1, t1)
      const s0 = sectorAngles(COVER_SLOT_TWIST * t0)
      const s1 = sectorAngles(COVER_SLOT_TWIST * t1)
      for (let k = 0; k < spokeCols; k++) {
        addDiscQuad(
          r0,
          aBase + s0.spoke[k],
          r1,
          aBase + s1.spoke[k],
          aBase + s1.spoke[k + 1],
          aBase + s0.spoke[k + 1],
        )
      }

      // Left & right walls of slot i
      addWallQuad(r0, aBase + s0.slot[0], r1, aBase + s1.slot[0], true)
      addWallQuad(
        r0,
        aBase + s0.slot[slotCols],
        r1,
        aBase + s1.slot[slotCols],
        false,
      )
    }

    // Inner & outer arc walls of slot i
    for (let k = 0; k < slotCols; k++) {
      addWallQuad(
        COVER_SLOT_R0,
        aBase + base0.slot[k],
        COVER_SLOT_R0,
        aBase + base0.slot[k + 1],
        false,
      )
      addWallQuad(
        COVER_SLOT_R1,
        aBase + base1.slot[k],
        COVER_SLOT_R1,
        aBase + base1.slot[k + 1],
        true,
      )
    }

    // 4. Raised fin centered along the spoke
    const finR0 = COVER_SLOT_R0 - 0.002
    const finR1 = COVER_SLOT_R1 + 0.006
    const finHalf = 0.046
    const finBottom = xFront - 0.0008
    const finTop = finBottom + 0.0016
    const finCenter = aBase + pitch / 2 + COVER_SLOT_TWIST * 0.5
    for (let s = 0; s < slotSeg; s++) {
      const t0 = s / slotSeg
      const t1 = (s + 1) / slotSeg
      const r0 = lerp(finR0, finR1, t0)
      const r1 = lerp(finR0, finR1, t1)
      const tw0 = COVER_SLOT_TWIST * (t0 - 0.5)
      const tw1 = COVER_SLOT_TWIST * (t1 - 0.5)
      const a0L = finCenter + tw0 - finHalf
      const a0R = finCenter + tw0 + finHalf
      const a1L = finCenter + tw1 - finHalf
      const a1R = finCenter + tw1 + finHalf
      const u = (r: number, a: number): [number, number] => [
        Math.cos(a) * r,
        Math.sin(a) * r,
      ]
      pushQuad(
        pos,
        nrm,
        uv,
        idx,
        dishPoint(r0, a0L, finTop),
        dishPoint(r1, a1L, finTop),
        dishPoint(r1, a1R, finTop),
        dishPoint(r0, a0R, finTop),
        dishNormal(r0, a0L, 1),
        dishNormal(r1, a1L, 1),
        dishNormal(r1, a1R, 1),
        dishNormal(r0, a0R, 1),
        u(r0, a0L),
        u(r1, a1L),
        u(r1, a1R),
        u(r0, a0R),
      )
      const addFinSide = (
        ra: number,
        aa: number,
        rb: number,
        ab: number,
        flip: boolean,
      ) => {
        const p0t = dishPoint(ra, aa, finTop)
        const p1t = dishPoint(rb, ab, finTop)
        const p1b = dishPoint(rb, ab, finBottom)
        const p0b = dishPoint(ra, aa, finBottom)
        const dy = p1t[1] - p0t[1]
        const dz = p1t[2] - p0t[2]
        const len = Math.hypot(dy, dz) || 1
        const fs = flip ? -1 : 1
        const wn: [number, number, number] = [
          0,
          (-dz / len) * fs,
          (dy / len) * fs,
        ]
        if (flip) {
          pushQuad(
            pos,
            nrm,
            uv,
            idx,
            p0t,
            p0b,
            p1b,
            p1t,
            wn,
            wn,
            wn,
            wn,
            [0, 0],
            [0, 1],
            [1, 1],
            [1, 0],
          )
        } else {
          pushQuad(
            pos,
            nrm,
            uv,
            idx,
            p0t,
            p1t,
            p1b,
            p0b,
            wn,
            wn,
            wn,
            wn,
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          )
        }
      }
      addFinSide(r0, a0L, r1, a1L, false)
      addFinSide(r0, a0R, r1, a1R, true)
      if (s === 0) addFinSide(r0, a0L, r0, a0R, true)
      if (s === slotSeg - 1) addFinSide(r1, a1L, r1, a1R, false)
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

export function buildWheelCoverGeometry(
  halfWidth: number,
  high = true,
): THREE.BufferGeometry {
  const plane = coverPlaneX(halfWidth)
  const DEPTH = 0.01
  const parts = []
  // Keep segment counts divisible by COVER_SLOTS (12) so the outer rim and
  // hub hole align symmetrically with the cooling slots.
  const outerSeg = high ? 48 : 36
  const capSeg = high ? 24 : 12

  parts.push(buildCoverMeshGeometry(plane, DEPTH, high))

  const SKIRT = 0.021
  const skirt = new THREE.CylinderGeometry(
    COVER_OUTER,
    COVER_OUTER - 0.0035,
    SKIRT,
    outerSeg,
    1,
    true,
  )
  skirt.rotateZ(-Math.PI / 2)
  skirt.translate(plane + coverDish(COVER_OUTER) + DEPTH - SKIRT / 2, 0, 0)
  parts.push(skirt)

  const capX = plane + coverDish(0.03) + DEPTH

  const collar = new THREE.CylinderGeometry(0.0555, 0.058, 0.0055, capSeg)
  collar.rotateZ(-Math.PI / 2)
  collar.translate(capX - 0.0002, 0, 0)
  parts.push(collar)

  const SOCKET_R = 0.0435,
    SOCKET_DEPTH = 0.0068
  const wall = new THREE.CylinderGeometry(
    SOCKET_R,
    SOCKET_R - 0.0055,
    SOCKET_DEPTH,
    capSeg,
    1,
    true,
  )
  wall.rotateZ(-Math.PI / 2)
  wall.translate(capX + 0.0028 - SOCKET_DEPTH / 2, 0, 0)
  parts.push(wall)

  const land = new THREE.RingGeometry(SOCKET_R, 0.0555, capSeg, 1)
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
    4,
    16,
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
  const bell = new THREE.CylinderGeometry(0.058, 0.066, 0.06, 12, 1, true)
  bell.rotateZ(-Math.PI / 2)
  bell.translate(-0.03, 0, 0)
  parts.push(bell)
  const web = new THREE.RingGeometry(0.062, 0.101, 12, 1)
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
