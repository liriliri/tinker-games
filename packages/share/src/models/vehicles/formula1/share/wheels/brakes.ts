import * as THREE from 'three'
import { loftSolid } from '../chassis/geometry'
import { mergeGeometries } from '../../../../../lib/models/geometry'
import { clamp, lerp } from '../../../../../lib/math'
import { circlePoly } from './geometry'
import type { DetailLevel } from '../types'

export const DISC_RADIUS = 0.164
export const DISC_BAND_IN = 0.615

export function buildBrakeDiscGeometry(
  _detail: Exclude<DetailLevel, 'low'>,
): THREE.BufferGeometry {
  const rOuter = DISC_RADIUS,
    rInner = 0.098,
    thick = 0.032
  const shape = new THREE.Shape(circlePoly(rOuter, 28))
  shape.holes.push(new THREE.Path(circlePoly(rInner, 16, 0, 0, true)))

  const disc = new THREE.ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: false,
  })
  disc.translate(0, 0, -thick / 2)
  disc.rotateY(Math.PI / 2)
  return disc
}

export function buildCaliperGeometry(side: number): THREE.BufferGeometry {
  const parts = []
  const R = 0.17
  const body = new THREE.BoxGeometry(0.086, 0.13, 0.058)
  body.translate(0, R, -0.036)
  parts.push(body)
  const bridge = new THREE.BoxGeometry(0.068, 0.13, 0.052)
  bridge.translate(0, R, 0.038)
  parts.push(bridge)
  const spine = new THREE.BoxGeometry(0.06, 0.046, 0.14)
  spine.translate(0, R + 0.046, 0)
  parts.push(spine)

  const g = mergeGeometries(parts)
  g.translate(side * 0.01, 0, 0)
  return g
}

export function buildBrakeDuctGeometry(
  side: number,
  front: boolean,
  high: boolean,
  halfWidth: number,
): THREE.BufferGeometry {
  const parts = []
  const out = side // +1 towards the outside of the car
  const inner = -out * (halfWidth * 0.86) // inboard face of the wheel
  const fore = front ? -1 : 1
  const T0 = Math.PI * 0.14,
    TL = Math.PI * 1.72

  const drumSeg = high ? 16 : 14
  const drum = new THREE.CylinderGeometry(
    0.194,
    0.194,
    0.15,
    drumSeg,
    1,
    true,
    T0,
    TL,
  )
  drum.rotateZ(-Math.PI / 2)
  drum.translate(-out * 0.02, 0, 0)
  parts.push(drum)

  const plate = new THREE.RingGeometry(0.022, 0.1945, drumSeg, 1)
  plate.rotateY((out * Math.PI) / 2)
  plate.translate(-out * 0.093, 0, 0)
  parts.push(plate)

  const sx = (d: number): number => out * (halfWidth * 0.8 - d)
  const SHROUD = [
    [0.2085, 0.118, 0.03, 0.068],
    [0.118, 0.02, 0.068, 0.086],
  ]
  for (const [rA, rB, dA, dB] of SHROUD) {
    const cone = new THREE.CylinderGeometry(
      out > 0 ? rA : rB,
      out > 0 ? rB : rA,
      Math.abs(sx(dA) - sx(dB)),
      drumSeg,
      1,
      true,
    )
    cone.rotateZ(-Math.PI / 2)
    cone.translate(sx((dA + dB) / 2), 0, 0)
    parts.push(cone)
  }

  const fence = new THREE.CylinderGeometry(0.184, 0.184, 0.012, drumSeg)
  fence.rotateZ(Math.PI / 2)
  fence.translate(inner - out * 0.012, 0, 0)
  parts.push(fence)

  const mouthRing = (
    z: number,
    cx: number,
    cy: number,
    w: number,
    h: number,
    k: number,
  ): THREE.Vector3[] => {
    const pts = []
    const N = high ? 10 : 8
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2
      const ca = Math.cos(a),
        sa = Math.sin(a)
      const s = 1 / Math.pow(Math.abs(ca) ** k + Math.abs(sa) ** k, 1 / k)
      pts.push(new THREE.Vector3(cx + ca * s * w, cy + sa * s * h, z))
    }
    return pts
  }
  // Keep the bend inboard of the sidewall until it reaches the hub.
  const mouthX = -out * (halfWidth + 0.071)
  const mouthY = -0.042
  const sections = [
    mouthRing(fore * 0.184, mouthX, mouthY, 0.023, 0.036, 3),
    mouthRing(fore * 0.243, mouthX, mouthY, 0.027, 0.044, 3),
    mouthRing(fore * 0.247, mouthX, mouthY, 0.03, 0.047, 3),
    mouthRing(fore * 0.243, mouthX, mouthY, 0.034, 0.051, 3),
    mouthRing(fore * 0.196, mouthX, mouthY, 0.035, 0.053, 3),
    mouthRing(fore * 0.15, mouthX + out * 0.012, -0.048, 0.039, 0.055, 2.6),
    mouthRing(fore * 0.108, mouthX + out * 0.04, -0.052, 0.046, 0.057, 2.4),
    mouthRing(fore * 0.052, inner + out * 0.015, -0.046, 0.042, 0.055, 2.2),
  ]
  if (fore > 0) sections.reverse()
  const inlet = loftSolid(sections, { closed: true })
  parts.push(inlet)

  const splitter = new THREE.BoxGeometry(0.056, 0.004, 0.05)
  splitter.translate(mouthX, mouthY, fore * 0.211)
  parts.push(splitter)

  return mergeGeometries(parts)
}

const HEAT_RAMP = [
  [0.0, 0.0, 0.0, 0.0],
  [0.22, 0.09, 0.004, 0.001],
  [0.42, 0.42, 0.026, 0.003],
  [0.62, 0.98, 0.096, 0.01],
  [0.82, 1.68, 0.3, 0.03],
  [1.0, 2.55, 0.72, 0.09],
]

const _heat = new THREE.Color()

function heatRadiance(t01: number, out: THREE.Color): THREE.Color {
  const t = clamp(t01, 0, 1)
  let i = 0
  while (i < HEAT_RAMP.length - 2 && t > HEAT_RAMP[i + 1][0]) i++
  const a = HEAT_RAMP[i],
    b = HEAT_RAMP[i + 1]
  const k = (t - a[0]) / (b[0] - a[0] || 1)
  return out.setRGB(
    lerp(a[1], b[1], k),
    lerp(a[2], b[2], k),
    lerp(a[3], b[3], k),
    THREE.LinearSRGBColorSpace,
  )
}

export function applyHeat(
  material: THREE.MeshPhysicalMaterial | import('three/webgpu').MeshPhysicalNodeMaterial,
  t01: number,
  glazes = true,
): void {
  const t = clamp(t01, 0, 1)
  const u = material.userData.heatUniforms
  if (u) {
    heatRadiance(t, _heat)
    u.uGlowHot.value.copy(_heat)
    heatRadiance(t * 0.6, _heat)
    u.uGlowCool.value.copy(_heat)
  }
  material.userData.heat = t
  if (glazes) material.roughness = 0.72 - t * 0.24
}
