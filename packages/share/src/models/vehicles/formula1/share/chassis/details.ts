import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { loft, mergeGeometries } from '../../../../../lib/models/geometry'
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
const ARM_Y = MIRROR_Y - 0.066

// Sweep one thin fairing from the tub, under the mirror and up into its base.
// Each station gives lateral offset, height, depth and section half-thickness.
function mirrorArm(D: BodySpec, side: number) {
  const path = [
    [0.222, 0.516, -0.901, 0.018],
    [0.241, 0.59, -0.901, 0.009],
    [0.251, 0.622, -0.901, 0.006],
    [0.259, 0.634, -0.901, 0.005],
    [0.272, ARM_Y - 0.001, -0.901, 0.0045],
    [0.29, ARM_Y, -0.9, 0.004],
    [0.4, ARM_Y, -0.891, 0.004],
    [0.492, ARM_Y, -0.879, 0.004],
    [0.504, ARM_Y + 0.002, -0.877, 0.004],
    [0.514, ARM_Y + 0.008, -0.875, 0.004],
    [0.521, ARM_Y + 0.018, -0.874, 0.0045],
    [0.527, MIRROR_Y - 0.03, -0.873, 0.005],
    [0.534, MIRROR_Y - 0.015, -0.872, 0.007],
  ]
  const count = D.low ? 6 : D.extras ? 16 : 10
  const rows = path.map(([x, y, z, r], i) => {
    const direction = (a: number, b: number) =>
      new THREE.Vector2(
        path[b][0] - path[a][0],
        path[b][1] - path[a][1],
      ).normalize()
    const tangent = direction(Math.max(0, i - 1), i)
      .add(direction(i, Math.min(path.length - 1, i + 1)))
      .normalize()
    return Array.from({ length: count }, (_, j) => {
      const angle = (side * j * 2 * Math.PI) / count
      const offset = r * Math.cos(angle)
      return new THREE.Vector3(
        side * (x - tangent.y * offset),
        y + tangent.x * offset,
        z + 0.028 * Math.sin(angle),
      )
    })
  })
  const arm = loft(rows, { closed: true })
  // The projected paint has no UV seam, so share normals around the bend.
  const index = arm.getIndex()!
  for (let i = 0; i < index.count; i++) {
    const j = index.getX(i)
    if (j % (count + 1) === count) index.setX(i, j - count)
  }
  arm.computeVertexNormals()
  return arm
}

// The outer end sweeps back toward the driver. Both pieces use the same local glass plane.
function mountMirror(part: THREE.BufferGeometry, side: number) {
  part.rotateY(-side * 0.24)
  part.translate(side * 0.55, MIRROR_Y, -0.835)
  return part
}

export function buildMirrors(D: BodySpec) {
  const shells: THREE.BufferGeometry[] = []
  const bezels: THREE.BufferGeometry[] = []
  for (const side of [-1, 1]) {
    const first = shells.length
    shells.push(mirrorArm(D, side))
    if (D.low) {
      shells.push(
        mountMirror(
          new THREE.BoxGeometry(0.206, 0.068, 0.059).translate(0, 0, -0.0295),
          side,
        ),
      )
    } else {
      const shell = new RoundedBoxGeometry(
        0.206,
        0.068,
        0.074,
        D.extras ? 2 : 1,
        0.016,
      )
      shell.translate(0, 0, -0.037)
      const { position } = shell.attributes
      for (let i = 0; i < position.count; i++) {
        const taper = THREE.MathUtils.smoothstep(
          -position.getZ(i),
          0.015,
          0.074,
        )
        position.setX(i, position.getX(i) * (1 - taper * 0.16))
        position.setY(i, position.getY(i) * (1 - taper * 0.46))
      }
      shell.computeVertexNormals()
      shells.push(mountMirror(shell, side))
      const bezel = new RoundedBoxGeometry(0.196, 0.058, 0.012, 1, 0.006)
      bezel.translate(0, 0, -0.002)
      bezels.push(matteUV(mountMirror(bezel, side)))
    }
    // The inlet sits at a different depth and height on each chassis.
    const footZ = D.pod[0].z + 0.045
    const pod = stationAt(D.pod, footZ)
    const foot = skinPoint(pod, side, Math.PI / 2)
    const footY = foot.y - 0.012
    // The extrusion bevel extends past the outline. Keep its cap just
    // below the arm centreline, clear of the curved upper surface.
    const thickness = 0.012
    const bevel = 0.18
    const braceTop = ARM_Y - thickness * bevel - 0.0005
    const elbow = THREE.MathUtils.lerp(footY, braceTop, 0.55)
    const brace = plateGeometry(
      [
        [footZ - 0.025, footY],
        [footZ + 0.025, footY],
        [-0.857, elbow],
        [-0.869, braceTop],
        [-0.893, braceTop],
        [-0.879, elbow - 0.008],
      ],
      thickness,
      {
        bevel,
        curl: (y) =>
          THREE.MathUtils.lerp(
            foot.x,
            side * 0.475,
            Math.min(1, (y - footY) / (braceTop - footY)),
          ),
      },
    )
    shells.push(brace)
    // Keep both mounts within the housing's paint band even below the mirror.
    for (const part of shells.slice(first)) {
      const { position, uv } = part.attributes
      for (let i = 0; i < position.count; i++) {
        const height = Math.max(position.getY(i) - MIRROR_Y, -0.034)
        uv.setX(i, 0.25 - side * (0.12 + height))
      }
    }
  }
  return {
    shells: bodyUV(mergeGeometries(shells)),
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
