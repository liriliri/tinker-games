import { mergeGeometries } from '../../../../../lib/models/geometry'
import { type BodySpec, skinPoint } from './body'
import {
  WEAVE,
  bodyLoft,
  buildWingGeometry,
  matteUV,
  plateGeometry,
  shutline,
  stationAt,
  type WingStation,
} from './geometry'
import type { DetailSpec } from './spec'
import * as THREE from 'three'

export function buildMirrors(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const stalk: WingStation[] = []
    for (let k = 0; k <= 4; k++) {
      const t = k / 4
      stalk.push({
        x: side * (0.33 + t * 0.232),
        zLE: -0.404 - t * 0.01,
        y: 0.588 + t * 0.008,
        chord: 0.115,
        aoa: 0.06,
      })
    }
    if (side < 0) stalk.reverse()
    parts.push(
      buildWingGeometry(stalk, {
        profileN: 4,
        thickness: 0.12,
        camber: 0.02,
      }),
    )

    const pod = bodyLoft(
      [
        {
          z: -0.454,
          x: side * 0.568,
          hw: 0.026,
          yTop: 0.626,
          yBot: 0.572,
          nTop: 3,
          nBot: 3,
        },
        {
          z: -0.412,
          x: side * 0.574,
          hw: 0.036,
          yTop: 0.636,
          yBot: 0.564,
          nTop: 4,
          nBot: 4,
        },
        {
          z: -0.366,
          x: side * 0.574,
          hw: 0.036,
          yTop: 0.636,
          yBot: 0.564,
          nTop: 5,
          nBot: 5,
        },
        {
          z: -0.352,
          x: side * 0.572,
          hw: 0.032,
          yTop: 0.632,
          yBot: 0.568,
          nTop: 5,
          nBot: 5,
        },
      ],
      D.extras ? 14 : 8,
      { tile: WEAVE.carbon },
    )
    parts.push(pod)
  }
  return mergeGeometries(parts)
}

export function buildMirrorGlass(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const g = new THREE.PlaneGeometry(0.066, 0.062)
    g.rotateY(Math.PI)
    g.translate(side * 0.574, 0.6, -0.346)
    parts.push(g)
  }
  return mergeGeometries(parts)
}

export function buildLouvres(D: BodySpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const n = D.kit.vents
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1)
      const z = 1.02 + t * 0.56
      const st = stationAt(D.cover, z)
      const p = skinPoint(st, side, 0.72 - t * 0.1)
      const g = new THREE.BoxGeometry(0.01, 0.028, 0.49 / n)
      g.rotateX(-0.22)
      g.rotateZ(side * 0.24)
      g.translate(p.x + side * 0.003, p.y, z)
      parts.push(matteUV(g))
    }

    for (let i = 0; i < 5; i++) {
      const t = i / 4
      const z = 1.06 + t * 0.42
      const st = stationAt(D.pod, z)
      const p = skinPoint(st, side, 0.6 + t * 0.14)
      const g = new THREE.BoxGeometry(0.013, 0.026, 0.128)
      g.rotateX(-0.1)
      g.rotateZ(side * 0.34)
      g.translate(p.x + side * 0.004, p.y, z)
      parts.push(matteUV(g))
    }
  }
  return mergeGeometries(parts)
}

export function buildShutlines(D: BodySpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  parts.push(shutline(D.nose, -1.352, D.ring))
  parts.push(shutline(D.nose, -2.28, D.ring, { grow: 0.003 }))
  parts.push(shutline(D.cover, 0.76, D.ring, { grow: 0.003 }))
  parts.push(shutline(D.cover, 1.7, D.ring, { grow: 0.003 }))
  for (const side of [-1, 1]) {
    const pod = D.pod.map((s) => ({ ...s, x: side * s.x }))
    parts.push(shutline(pod, 0.3, D.ring, { grow: 0.003 }))
    parts.push(shutline(pod, 1.12, D.ring, { grow: 0.003 }))
  }
  return mergeGeometries(parts)
}

export function buildSuspensionFairings(D: DetailSpec): {
  carbon: THREE.BufferGeometry
  metal: THREE.BufferGeometry
} {
  const parts: THREE.BufferGeometry[] = []
  const metal: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const upper: WingStation[] = []
    for (let k = 0; k <= 3; k++) {
      const t = k / 3
      upper.push({
        x: side * (0.196 + t * 0.104),
        zLE: -1.88 + t * 0.03,
        y: 0.346 - t * 0.006,
        chord: 0.36 - t * 0.07,
        aoa: 0.04,
      })
    }
    if (side < 0) upper.reverse()
    parts.push(
      buildWingGeometry(upper, {
        profileN: D.extras ? 7 : 4,
        thickness: 0.075,
        camber: 0.0,
        tile: WEAVE.carbonMatte,
      }),
    )

    const keel = plateGeometry(
      [
        [-2.03, 0.108],
        [-1.23, 0.104],
        [-1.23, 0.196],
        [-2.03, 0.186],
      ],
      0.052,
      { curveSegments: 2, bevel: 0.15 },
    )
    keel.translate(side * 0.208, 0, 0)
    parts.push(matteUV(keel))

    const rear = plateGeometry(
      [
        [1.86, 0.3],
        [2.14, 0.32],
        [2.14, 0.42],
        [1.86, 0.43],
      ],
      0.034,
    )
    rear.translate(side * 0.11, 0, 0)
    parts.push(matteUV(rear))

    const fr = plateGeometry(
      [
        [-1.5, 0.372],
        [-1.298, 0.398],
        [-1.318, 0.502],
        [-1.472, 0.494],
      ],
      0.026,
      { curveSegments: 1, bevel: 0.2 },
    )
    fr.translate(side * 0.25, 0, 0)
    metal.push(matteUV(fr))
    const fbar = new THREE.CylinderGeometry(
      0.024,
      0.024,
      0.116,
      D.extras ? 12 : 6,
    )
    fbar.rotateZ(Math.PI / 2)
    fbar.translate(side * 0.204, 0.446, -1.392)
    metal.push(matteUV(fbar))

    const rr = plateGeometry(
      [
        [1.628, 0.15],
        [1.812, 0.132],
        [1.868, 0.284],
        [1.706, 0.296],
      ],
      0.026,
      { curveSegments: 1, bevel: 0.2 },
    )
    rr.translate(side * 0.176, 0, 0)
    metal.push(matteUV(rr))
    const rbar = new THREE.CylinderGeometry(
      0.026,
      0.026,
      0.15,
      D.extras ? 12 : 6,
    )
    rbar.rotateZ(Math.PI / 2)
    rbar.translate(side * 0.11, 0.268, 1.788)
    metal.push(matteUV(rbar))
  }

  if (D.extras) {
    const heave = new THREE.CylinderGeometry(0.03, 0.03, 0.256, 14)
    heave.rotateZ(Math.PI / 2)
    heave.translate(0, 0.47, -1.318)
    metal.push(matteUV(heave))
    const rheave = new THREE.CylinderGeometry(0.028, 0.028, 0.19, 14)
    rheave.rotateZ(Math.PI / 2)
    rheave.translate(0, 0.352, 1.706)
    metal.push(matteUV(rheave))
    for (const side of [-1, 1]) {
      const cam = new THREE.BoxGeometry(0.05, 0.045, 0.09)
      cam.translate(side * 0.15, 0.302, -2.18)
      parts.push(matteUV(cam))
      const stalk = new THREE.BoxGeometry(0.018, 0.07, 0.03)
      stalk.translate(side * 0.15, 0.257, -2.18)
      parts.push(matteUV(stalk))
    }
  }
  return { carbon: mergeGeometries(parts), metal: mergeGeometries(metal) }
}
