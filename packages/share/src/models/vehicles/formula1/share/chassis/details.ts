import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from '../../../../../lib/models/geometry'
import { type BodySpec, skinPoint } from './body'
import {
  WEAVE,
  bodyUV,
  buildWingGeometry,
  matteUV,
  plateGeometry,
  shutline,
  stationAt,
  type WingStation,
} from './geometry'
import type { DetailSpec } from './spec'
import * as THREE from 'three'

const MIRROR_Y = 0.707
const ARM_Y = MIRROR_Y - 0.027

// The outer end sweeps back toward the driver. Both pieces use the same local glass plane.
function mountMirror(part: THREE.BufferGeometry, side: number) {
  part.rotateY(-side * 0.24)
  part.translate(side * 0.55, MIRROR_Y, -0.835)
  return part
}

export function buildMirrors(D: BodySpec) {
  const shells: THREE.BufferGeometry[] = []
  const supports: THREE.BufferGeometry[] = []
  const bezels: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    if (D.low) {
      shells.push(
        mountMirror(
          new THREE.BoxGeometry(0.206, 0.068, 0.059).translate(0, 0, -0.0295),
          side,
        ),
      )
      supports.push(
        new THREE.BoxGeometry(0.28, 0.024, 0.054).translate(
          side * 0.39,
          ARM_Y,
          -0.89,
        ),
        new THREE.BoxGeometry(0.03, 0.17, 0.05).translate(
          side * 0.27,
          0.6,
          -0.89,
        ),
      )
      continue
    }
    const shell = new RoundedBoxGeometry(
      0.206,
      0.068,
      0.074,
      D.extras ? 2 : 1,
      0.016,
    )
    shell.translate(0, 0, -0.037)
    const { position, uv } = shell.attributes
    for (let i = 0; i < position.count; i++) {
      const taper = THREE.MathUtils.smoothstep(-position.getZ(i), 0.015, 0.074)
      position.setX(i, position.getX(i) * (1 - taper * 0.16))
      position.setY(i, position.getY(i) * (1 - taper * 0.46))
      uv.setX(i, 0.25 - side * (0.12 + position.getY(i)))
    }
    shell.computeVertexNormals()
    shells.push(mountMirror(shell, side))
    const bezel = new RoundedBoxGeometry(0.196, 0.058, 0.012, 1, 0.006)
    bezel.translate(0, 0, -0.002)
    bezels.push(matteUV(mountMirror(bezel, side)))
    // The broad inboard fairing rises and narrows into the back of the housing.
    const arm: WingStation[] = [
      { x: side * 0.244, y: ARM_Y - 0.004, zLE: -0.951, chord: 0.092, aoa: 0 },
      { x: side * 0.303, y: ARM_Y, zLE: -0.947, chord: 0.085, aoa: 0 },
      { x: side * 0.39, y: ARM_Y + 0.005, zLE: -0.94, chord: 0.069, aoa: 0 },
      { x: side * 0.464, y: ARM_Y + 0.013, zLE: -0.926, chord: 0.055, aoa: 0 },
      {
        x: side * 0.515,
        y: MIRROR_Y - 0.008,
        zLE: -0.913,
        chord: 0.054,
        aoa: 0,
      },
    ]
    if (side < 0) arm.reverse()
    const armGeometry = buildWingGeometry(arm, {
      profileN: D.extras ? 8 : 5,
      thickness: 0.24,
      camber: 0.02,
    })
    // Sink the wide foot into the sloping tub and carry the top into the arm.
    const postHeight = ARM_Y + 0.003 - 0.518
    const post = new RoundedBoxGeometry(
      0.024,
      postHeight,
      0.064,
      D.extras ? 2 : 1,
      0.009,
    )
    const vertices = post.attributes.position
    for (let i = 0; i < vertices.count; i++) {
      const t = vertices.getY(i) / postHeight + 0.5
      const taper = THREE.MathUtils.smoothstep(t, 0, 1)
      vertices.setX(
        i,
        vertices.getX(i) * (1.8 - taper) + side * (0.224 + 0.055 * taper),
      )
      vertices.setZ(i, vertices.getZ(i) * (1.1 - 0.22 * taper) - 0.008 * taper)
    }
    post.translate(0, 0.518 + postHeight / 2, -0.906)
    post.computeVertexNormals()
    // Sample the same stripe of body lacquer as the adjoining mirror shell.
    for (const painted of [armGeometry, post]) {
      const { position, uv } = painted.attributes
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, 0.25 - side * (0.12 + position.getY(i) - MIRROR_Y))
      }
      shells.push(painted)
    }

    // The inlet sits at a different depth and height on each chassis.
    const footZ = D.pod[0].z + 0.045
    const pod = stationAt(D.pod, footZ)
    const foot = skinPoint(pod, side, Math.PI / 2)
    const footY = foot.y - 0.012
    const braceTop = MIRROR_Y - 0.017
    const elbow = THREE.MathUtils.lerp(footY, braceTop, 0.55)
    const brace = plateGeometry(
      [
        [footZ - 0.025, footY],
        [footZ + 0.025, footY],
        [-0.857, elbow],
        [-0.86, braceTop],
        [-0.882, braceTop],
        [-0.879, elbow - 0.008],
      ],
      0.012,
      {
        bevel: 0.18,
        curl: (y) =>
          THREE.MathUtils.lerp(
            foot.x,
            side * 0.516,
            (y - footY) / (braceTop - footY),
          ),
      },
    )
    supports.push(matteUV(brace))
  }
  return {
    shells: bodyUV(mergeGeometries(shells)),
    supports: mergeGeometries(supports),
    bezels: bezels.length ? mergeGeometries(bezels) : undefined,
  }
}

export function buildMirrorGlass(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const shape = new THREE.Shape()
    shape.moveTo(-0.085, -0.025)
    shape.lineTo(0.085, -0.025)
    shape.quadraticCurveTo(0.094, -0.025, 0.094, -0.016)
    shape.lineTo(0.094, 0.016)
    shape.quadraticCurveTo(0.094, 0.025, 0.085, 0.025)
    shape.lineTo(-0.085, 0.025)
    shape.quadraticCurveTo(-0.094, 0.025, -0.094, 0.016)
    shape.lineTo(-0.094, -0.016)
    shape.quadraticCurveTo(-0.094, -0.025, -0.085, -0.025)
    const glass = new THREE.ShapeGeometry(shape, 4)
    const { position, uv } = glass.attributes
    // The rear camera sees car-left on its right. Overlap the centre so
    // a following car remains visible in both mirrors.
    for (let i = 0; i < position.count; i++) {
      const u = position.getX(i) / 0.188 + 0.5
      uv.setXY(
        i,
        (side < 0 ? 1 : 0.57) - u * 0.57,
        position.getY(i) / 0.05 + 0.5,
      )
    }
    glass.translate(0, 0, 0.0045)
    parts.push(mountMirror(glass, side))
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
