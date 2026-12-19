import * as THREE from 'three'
import { mergeGeometries } from '../../../../../lib/three/geometry'
import type { DetailSpec } from './spec'
import { HELMET_UV_SPARE } from '../livery/helmet'

const HELMET_C = new THREE.Vector3(0, 0.69, -0.196)
const HELMET_R = 0.142

export function buildHelmetShell(D: DetailSpec): THREE.BufferGeometry {
  const seg = D.extras ? 36 : 12
  const helmet = new THREE.SphereGeometry(HELMET_R, seg, Math.max(8, seg - 6))
  helmet.scale(1.12, 1.05, 1.0)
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

const VISOR_PHI = Math.PI * 0.685,
  VISOR_PHI_LEN = Math.PI * 0.63
const VISOR_THETA = Math.PI * 0.415,
  VISOR_THETA_LEN = Math.PI * 0.19

export function buildVisorBezel(D: DetailSpec): THREE.BufferGeometry {
  const seg = D.extras ? 24 : 10
  const d = Math.PI * 0.026
  const R = HELMET_R * 1.026
  const strips: [number, number, number, number][] = [
    [VISOR_PHI - d, VISOR_PHI_LEN + 2 * d, VISOR_THETA - d, d], // brow
    [VISOR_PHI - d, VISOR_PHI_LEN + 2 * d, VISOR_THETA + VISOR_THETA_LEN, d], // chin lip
    [VISOR_PHI - d, d, VISOR_THETA - d, VISOR_THETA_LEN + 2 * d],
    [VISOR_PHI + VISOR_PHI_LEN, d, VISOR_THETA - d, VISOR_THETA_LEN + 2 * d],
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
