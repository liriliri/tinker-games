/**
 * Cockpit, steering wheel, driver, gloves and helmet.
 */

import { mergeGeometries } from '../../../../lib/three/geometry'
import { TUB } from './chassisBody'
import {
  WEAVE,
  bodySection,
  loftSolid,
  loftUV,
  smooth,
  stationAt,
} from './chassisGeometry'
import type { DetailSpec } from './chassisSpec'
import { HELMET_UV_SPARE } from './liveryHelmet'
import * as THREE from 'three'

// Cockpit opening: coaming rim, interior trough, headrest surround.
//
// SPLIT ACROSS TWO MATERIALS ON PURPOSE. All of this in `cockpitTrim` makes the
// cockpit read as "a floating helmet in a hole": the shoulders were already
// modelled, they were just black-on-black. The coaming rim is exposed CARBON on
// a real car, so it goes to `carbonMatte` and the trough and headrest stay black.
export function buildCockpit(D: DetailSpec): {
  trim: THREE.BufferGeometry
  carbon: THREE.BufferGeometry
} {
  const parts: THREE.BufferGeometry[] = []
  const carbon: THREE.BufferGeometry[] = []
  const seg = D.extras ? 26 : 14

  const rimPath: { z: number; hw: number; y: number }[] = []
  for (let i = 0; i <= seg; i++) {
    const t = i / seg
    const z = -0.64 + t * 0.84
    const hw =
      0.3 * Math.sqrt(Math.max(0.02, 1 - Math.pow((t - 0.46) / 0.6, 2)))
    const st = stationAt(TUB, z)
    rimPath.push({ z, hw, y: st.yTop })
  }
  const rimSections: THREE.Vector3[][] = []
  for (const p of rimPath) {
    const pts: THREE.Vector3[] = []
    const n = 8
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      pts.push(
        new THREE.Vector3(
          Math.cos(a) * (p.hw + 0.026),
          p.y - 0.012 + Math.sin(a) * 0.016,
          p.z,
        ),
      )
    }
    rimSections.push(pts)
  }
  {
    const g = loftSolid(rimSections, { closed: true })
    g.computeVertexNormals()
    carbon.push(
      loftUV(g, rimSections, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1]),
    )
  }

  const trough: THREE.Vector3[][] = []
  for (let i = 0; i <= seg; i++) {
    const t = i / seg
    const z = -0.64 + t * 0.84
    const hw =
      0.286 * Math.sqrt(Math.max(0.02, 1 - Math.pow((t - 0.46) / 0.6, 2)))
    const st = stationAt(TUB, z)
    trough.push(
      bodySection(D.extras ? 18 : 10, {
        z,
        hw,
        yTop: st.yTop - 0.006,
        yBot: st.yTop - 0.3,
        nTop: 6,
        nBot: 3,
      }),
    )
  }
  {
    const g = loftSolid(trough, { closed: true })
    g.computeVertexNormals()
    parts.push(g)
  }

  // HEADREST. A STEPPED extraction pad: a tall centre block behind the helmet
  // with two lower wings wrapping round the driver's ears. The step gives it a
  // shading break at chase distance.
  const hr: THREE.Vector3[][] = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    const z = 0.014 + t * 0.252
    // The step: the pad's crown holds 0.700 for the first 40% and then drops.
    const drop = Math.pow(smooth(0.34, 0.62, t), 1.4) * 0.062
    hr.push(
      bodySection(D.extras ? 16 : 10, {
        z,
        hw: 0.246 - Math.pow(t, 1.6) * 0.052,
        yTop: 0.702 - drop,
        yBot: 0.492,
        nTop: 3.6 - t * 0.8,
        nBot: 4,
      }),
    )
  }
  {
    const g = loftSolid(hr, { closed: true })
    g.computeVertexNormals()
    parts.push(g)
  }
  if (D.extras) {
    for (const side of [-1, 1]) {
      const pad: THREE.Vector3[][] = []
      for (let i = 0; i <= 6; i++) {
        const t = i / 6
        const z = -0.03 + t * 0.23
        pad.push(
          bodySection(D.extras ? 12 : 8, {
            z,
            x: side * 0.15,
            hw: 0.086 - Math.pow(t, 2) * 0.026,
            yTop: 0.606 - t * 0.03,
            yBot: 0.47,
            nTop: 3.0,
            nBot: 3.4,
          }),
        )
      }
      const g = loftSolid(pad, { closed: true })
      g.computeVertexNormals()
      parts.push(g)
    }
  }

  const dash = new THREE.BoxGeometry(0.3, 0.09, 0.12)
  dash.translate(0, 0.52, -0.56)
  parts.push(dash)
  return { trim: mergeGeometries(parts), carbon: mergeGeometries(carbon) }
}

// DRIVER — shoulders, arms, HANS collar, and a six-point harness.
//
// Split into two buckets. The body goes to `paintSecondary` because a race suit
// is team-coloured cloth, and because a black driver inside a black tub is
// invisible however well he is modelled. The HANS collar and the harness
// hardware stay black `cockpitTrim`.

const _qA = new THREE.Quaternion(),
  _vA = new THREE.Vector3(),
  _vB = new THREE.Vector3(0, 1, 0)
function aimY(
  g: THREE.BufferGeometry,
  dx: number,
  dy: number,
  dz: number,
): THREE.BufferGeometry {
  _vA.set(dx, dy, dz).normalize()
  return g.applyQuaternion(_qA.setFromUnitVectors(_vB, _vA))
}

// A gloved hand closed on one of the wheel's 3-/9-o'clock grips.
//
// Authored in the STEERING WHEEL's own local frame, then put through exactly
// the transform `buildSteeringWheel.place` applies. Author against the grip,
// never against car-local: the two disagree by 23 deg.
function gloveGeometry(side: number): THREE.BufferGeometry[] {
  const s = side
  const out: THREE.BufferGeometry[] = []
  const push = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    out.push(g)
    return g
  }

  // Back of the hand, wrapped round the outboard face of the 20 mm rim tube.
  const palm = new THREE.SphereGeometry(1, 12, 9)
  palm.scale(0.021, 0.045, 0.03)
  palm.translate(s * 0.019, 0.004, 0.003)
  push(palm)

  const FY = [0.031, 0.011, -0.009, -0.028]
  const LEN = [1.0, 1.0, 0.94, 0.86]
  for (let i = 0; i < 4; i++) {
    const y = FY[i],
      k = LEN[i],
      r = 0.0098 - i * 0.0007
    const knuck = new THREE.SphereGeometry(r * 1.14, 8, 6)
    knuck.translate(s * 0.014, y, -0.01)
    push(knuck)

    const prox = new THREE.CapsuleGeometry(r, 0.021 * k, 2, 8)
    aimY(prox, -s * 0.62, 0, -0.78)
    prox.translate(s * 0.005, y, -0.021)
    push(prox)

    const tip = new THREE.CapsuleGeometry(r * 0.86, 0.016 * k, 2, 8)
    aimY(tip, -s * 0.96, 0, -0.28)
    tip.translate(-s * 0.015, y - 0.001, -0.026)
    push(tip)
  }

  // Thumb: laid ALONG the top of the rim, not wrapped round it.
  const thumb = new THREE.CapsuleGeometry(0.0108, 0.03, 3, 8)
  aimY(thumb, -s * 0.2, 0.9, -0.39)
  thumb.translate(s * 0.014, 0.044, -0.012)
  push(thumb)

  // Grip-side cuff so the wrist is not an open tube where the forearm meets it.
  const cuff = new THREE.CylinderGeometry(0.027, 0.031, 0.026, 10, 1)
  cuff.translate(s * 0.006, -0.046, 0.004)
  push(cuff)

  for (const g of out) {
    g.rotateZ(0.3 * s)
    g.translate(s * 0.128, -0.02, 0.026)
    g.rotateX(-0.4)
    g.translate(0, 0.54, -0.492)
  }
  return out
}

export function buildDriverBody(D: DetailSpec): {
  trim: THREE.BufferGeometry
  suit: THREE.BufferGeometry | null
} {
  const parts: THREE.BufferGeometry[] = []
  const suit: THREE.BufferGeometry[] = []
  const seg = D.extras ? 14 : 6
  const body = D.extras ? suit : parts

  const shoulders = new THREE.CapsuleGeometry(
    0.118,
    0.256,
    Math.max(3, seg >> 1),
    seg,
  )
  shoulders.rotateZ(Math.PI / 2)
  shoulders.scale(1.0, 1.06, 0.84)
  shoulders.translate(0, 0.506, 0.046)
  body.push(shoulders)

  const chest = new THREE.CapsuleGeometry(
    0.104,
    0.13,
    Math.max(3, seg >> 1),
    seg,
  )
  chest.rotateZ(Math.PI / 2)
  chest.scale(1.0, 0.92, 1.9)
  chest.translate(0, 0.47, -0.126)
  body.push(chest)

  // HANS collar — always black, it is a moulded composite part.
  const collar = new THREE.TorusGeometry(
    0.112,
    0.03,
    Math.max(4, seg >> 1),
    seg,
  )
  collar.rotateX(Math.PI / 2 - 0.22)
  collar.translate(0, 0.602, -0.016)
  parts.push(collar)

  if (D.extras) {
    for (const side of [-1, 1]) {
      const upper = new THREE.CapsuleGeometry(0.048, 0.204, 3, 10)
      upper.rotateX(1.2)
      upper.translate(side * 0.154, 0.516, -0.184)
      body.push(upper)

      const cuff = new THREE.CapsuleGeometry(0.045, 0.03, 3, 10)
      cuff.rotateX(1.34)
      cuff.translate(side * 0.14, 0.514, -0.286)
      parts.push(cuff)
      // The forearm is BLACK, not suit colour: real suits are dark from the elbow
      // down, and a pale grey pipe in a light team secondary is the "clay" look.
      const fore = new THREE.CapsuleGeometry(0.042, 0.18, 3, 10)
      fore.rotateX(1.42)
      fore.scale(0.92, 1.0, 0.92)
      fore.translate(side * 0.128, 0.512, -0.372)
      parts.push(fore)
      // GLOVES ARE BLACK, and they close on the wheel grips at (+-0.128, 0.532,
      // -0.460). A fist is 95 mm, not 108 — and AND A FIST IS NOT A SPHERE: what
      // says "a hand holding something" is four separated finger tubes.
      for (const g of gloveGeometry(side)) parts.push(g)
    }

    // SIX-POINT HARNESS. Four 50 mm webbing straps: two over the shoulders from
    // the headrest bulkhead, two across the lap. Thin slabs, not decal planes.
    for (const side of [-1, 1]) {
      const strap = new THREE.BoxGeometry(0.07, 0.36, 0.014)
      strap.rotateX(-0.46)
      strap.rotateZ(side * 0.22)
      strap.translate(side * 0.092, 0.508, -0.168)
      parts.push(strap)
      const lap = new THREE.BoxGeometry(0.056, 0.014, 0.14)
      lap.rotateX(0.24)
      lap.rotateY(side * 0.3)
      lap.translate(side * 0.104, 0.408, -0.22)
      parts.push(lap)
    }
    const buckle = new THREE.BoxGeometry(0.084, 0.07, 0.02)
    buckle.rotateX(-0.34)
    buckle.translate(0, 0.428, -0.278)
    parts.push(buckle)
  }
  return {
    trim: mergeGeometries(parts),
    suit: suit.length ? mergeGeometries(suit) : null,
  }
}

const HELMET_C = new THREE.Vector3(0, 0.69, -0.196)
const HELMET_R = 0.142

// Helmet shell. The sphere keeps THREE's own spherical unwrap, because
// `livery.helmetTexture()` is authored directly against it: u = phi/2pi with the
// seam at the BACK, v = 1 at the crown. The helmet is rotated so phi = pi lands
// dead ahead (-Z), putting the visor aperture over the eyes. The aero fin and
// chin bar are merged in, with their UVs pinned into the flat strip the texture
// reserves at v < HELMET_UV_SPARE.
export function buildHelmetShell(D: DetailSpec): THREE.BufferGeometry {
  // 36 x 30 segments at high detail: at 24 x 18 the crown showed visible facets.
  const seg = D.extras ? 36 : 12
  const helmet = new THREE.SphereGeometry(HELMET_R, seg, Math.max(8, seg - 6))
  // Scale BEFORE the quarter turn, so the long axis ends up front-to-back.
  helmet.scale(1.12, 1.05, 1.0)
  // SphereGeometry puts u = 0.5 (phi = pi) at +X; a quarter turn swings it to -Z,
  // so the painted visor lands over the eyes and the seam is at the back.
  helmet.rotateY(Math.PI / 2)
  helmet.translate(HELMET_C.x, HELMET_C.y, HELMET_C.z)
  const parts: THREE.BufferGeometry[] = [helmet]

  if (D.extras) {
    const pin = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      const uv = g.getAttribute('uv')
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, HELMET_UV_SPARE * 0.5)
      uv.needsUpdate = true
      return g
    }
    const fin = new THREE.BoxGeometry(0.015, 0.032, 0.168)
    fin.rotateX(-0.1)
    fin.translate(0, 0.83, -0.156)
    parts.push(pin(fin))
    const chin = new THREE.BoxGeometry(0.15, 0.048, 0.046)
    chin.translate(0, 0.618, -0.33)
    parts.push(pin(chin))
    const chinDuct = new THREE.BoxGeometry(0.062, 0.026, 0.024)
    chinDuct.translate(0, 0.62, -0.352)
    parts.push(pin(chinDuct))
    for (const side of [-1, 1]) {
      const brow = new THREE.BoxGeometry(0.038, 0.018, 0.03)
      brow.rotateX(0.34)
      brow.translate(side * 0.052, 0.79, -0.3)
      parts.push(pin(brow))
    }
    for (let i = 0; i < 2; i++) {
      const tab = new THREE.BoxGeometry(0.006, 0.03, 0.02)
      tab.rotateY(0.3)
      tab.translate(-0.128 - i * 0.005, 0.706, -0.286)
      parts.push(pin(tab))
    }
  }
  return mergeGeometries(parts)
}

// Visor aperture, in the sphere's own (phi, theta) parameters — the same window
// `livery.helmetTexture()` paints at u 0.235..0.765, v 0.115..0.665.
const VISOR_PHI = Math.PI * 0.685,
  VISOR_PHI_LEN = Math.PI * 0.63
const VISOR_THETA = Math.PI * 0.415,
  VISOR_THETA_LEN = Math.PI * 0.19

// VISOR BEZEL — four sphere-patch strips standing 4 mm proud all round the
// aperture, so the glass inside them reads as RECESSED. The shell cannot be cut:
// `livery.helmetTexture()` paints the visor band onto one continuous unwrap.
export function buildVisorBezel(D: DetailSpec): THREE.BufferGeometry {
  const seg = D.extras ? 24 : 10
  const d = Math.PI * 0.026
  const R = HELMET_R * 1.026
  const strips: [number, number, number, number][] = [
    [VISOR_PHI - d, VISOR_PHI_LEN + 2 * d, VISOR_THETA - d, d], // brow
    [VISOR_PHI - d, VISOR_PHI_LEN + 2 * d, VISOR_THETA + VISOR_THETA_LEN, d], // chin lip
    [VISOR_PHI - d, d, VISOR_THETA - d, VISOR_THETA_LEN + 2 * d], // side
    [VISOR_PHI + VISOR_PHI_LEN, d, VISOR_THETA - d, VISOR_THETA_LEN + 2 * d], // side
  ]
  const parts: THREE.BufferGeometry[] = []
  for (const [p0, pl, t0, tl] of strips) {
    const g = new THREE.SphereGeometry(
      R,
      Math.max(3, Math.round((seg * pl) / Math.PI)),
      Math.max(2, Math.round((seg * tl) / Math.PI)),
      p0,
      pl,
      t0,
      tl,
    )
    g.scale(1.12, 1.05, 1.0)
    g.rotateY(Math.PI / 2)
    g.translate(HELMET_C.x, HELMET_C.y, HELMET_C.z)
    parts.push(g)
  }
  return mergeGeometries(parts)
}

// Tinted visor, cut from the same sphere the helmet texture is painted for.
// Kept SMALL and inside the painted aperture: `materials.glass` is a double-sided,
// depth-write-off, 55%-opacity iridescent shader.
export function buildVisor(D: DetailSpec): THREE.BufferGeometry {
  const seg = D.extras ? 30 : 12
  const g = new THREE.SphereGeometry(
    HELMET_R * 1.01,
    seg,
    Math.max(8, seg - 8),
    VISOR_PHI,
    VISOR_PHI_LEN,
    VISOR_THETA,
    VISOR_THETA_LEN,
  )
  g.scale(1.12, 1.05, 1.0)
  g.rotateY(Math.PI / 2)
  g.translate(HELMET_C.x, HELMET_C.y, HELMET_C.z)
  return g
}

// Steering wheel. A real wheel is a black moulded carbon body with black rubber
// grips; only the shift paddles are metal. Going wholesale into `darkMetal`
// reads as grey plasticine from the cockpit eye point.
export function buildSteeringWheel(D: DetailSpec): {
  trim: THREE.BufferGeometry
  metal: THREE.BufferGeometry
} {
  const parts: THREE.BufferGeometry[] = []
  const shape = new THREE.Shape()
  const w = 0.14,
    h = 0.098,
    r = 0.026
  shape.moveTo(-w + r, -h)
  shape.lineTo(w - r, -h)
  shape.quadraticCurveTo(w, -h, w, -h + r)
  shape.lineTo(w, h - r)
  shape.quadraticCurveTo(w, h, w - r, h)
  shape.lineTo(-w + r, h)
  shape.quadraticCurveTo(-w, h, -w, h - r)
  shape.lineTo(-w, -h + r)
  shape.quadraticCurveTo(-w, -h, -w + r, -h)
  const hole = new THREE.Path()
  hole.moveTo(-0.062, -0.03)
  hole.lineTo(0.062, -0.03)
  hole.lineTo(0.062, 0.052)
  hole.lineTo(-0.062, 0.052)
  shape.holes.push(hole)
  const face = new THREE.ExtrudeGeometry(shape, {
    depth: 0.03,
    bevelEnabled: true,
    bevelSize: 0.006,
    bevelThickness: 0.005,
    bevelSegments: 1,
    curveSegments: D.extras ? 3 : 1,
  })
  parts.push(face)
  for (const side of [-1, 1]) {
    const grip = new THREE.CapsuleGeometry(0.02, 0.07, 2, D.extras ? 8 : 5)
    grip.rotateZ(0.3 * side)
    grip.translate(side * 0.128, -0.02, 0.026)
    parts.push(grip)
  }
  const metal: THREE.BufferGeometry[] = []
  // Shift paddles behind the wheel — the only metal on it.
  for (const side of [-1, 1]) {
    const p = new THREE.BoxGeometry(0.052, 0.088, 0.008)
    p.rotateY(side * 0.22)
    p.translate(side * 0.086, -0.01, -0.034)
    metal.push(p)
  }
  const place = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    g.rotateX(-0.4)
    g.translate(0, 0.54, -0.492)
    return g
  }
  return {
    trim: place(mergeGeometries(parts)),
    metal: place(mergeGeometries(metal)),
  }
}
