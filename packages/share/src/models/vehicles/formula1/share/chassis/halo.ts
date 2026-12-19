import * as THREE from 'three'
import { loft, mergeGeometries } from '../../../../../lib/three/geometry'
import {
  WEAVE,
  loftUV,
  matteUV,
  plateGeometry,
  strutRing,
  verticalLoft,
  type VerticalRow,
} from './geometry'
import type { DetailSpec } from './spec'

// The hoop and its painted sleeve must follow the same curve.
const HALO_SPINE: THREE.Vector3[] = [
  new THREE.Vector3(-0.352, 0.512, 0.216),
  new THREE.Vector3(-0.378, 0.606, -0.13),
  new THREE.Vector3(-0.32, 0.694, -0.47),
  new THREE.Vector3(-0.16, 0.742, -0.69),
  new THREE.Vector3(0.0, 0.752, -0.752),
  new THREE.Vector3(0.16, 0.742, -0.69),
  new THREE.Vector3(0.32, 0.694, -0.47),
  new THREE.Vector3(0.378, 0.606, -0.13),
  new THREE.Vector3(0.352, 0.512, 0.216),
]

export function haloProfile(n: number, grow = 0): THREE.Vector2[] {
  const pts: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const ca = Math.cos(a),
      sa = Math.sin(a)
    const taper = 1 - 0.58 * Math.max(0, sa)
    pts.push(
      new THREE.Vector2(
        ca * (0.017 * taper + grow),
        sa * (sa > 0 ? 0.05 + grow : 0.044 + grow),
      ),
    )
  }
  return pts
}

interface SweepResult {
  geometry: THREE.BufferGeometry
  sections: THREE.Vector3[][]
}

// Keep the profile upright to prevent twist through the bends.
export function sweepUpLocked(
  curve: THREE.Curve<THREE.Vector3>,
  profile: readonly THREE.Vector2[],
  segments: number,
): SweepResult {
  const up = new THREE.Vector3(0, 1, 0)
  const T = new THREE.Vector3(),
    N = new THREE.Vector3(),
    B = new THREE.Vector3()
  const sections: THREE.Vector3[][] = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const p = curve.getPointAt(t)
    curve.getTangentAt(t, T)
    N.crossVectors(up, T).normalize()
    B.crossVectors(T, N).normalize()
    sections.push(
      profile.map(
        (q) =>
          new THREE.Vector3(
            p.x + N.x * q.x + B.x * q.y,
            p.y + N.y * q.x + B.y * q.y,
            p.z + N.z * q.x + B.z * q.y,
          ),
      ),
    )
  }
  const g = loft(sections, { closed: true, caps: true })
  g.computeVertexNormals()
  return { geometry: g, sections }
}

export function haloCurve(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(HALO_SPINE, false, 'catmullrom', 0.5)
}

export function buildHalo(D: DetailSpec): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const ring = haloCurve()
  const { geometry, sections } = sweepUpLocked(
    ring,
    haloProfile(D.extras ? 16 : 9),
    D.arc,
  )
  parts.push(
    loftUV(geometry, sections, WEAVE.carbonMatte[0], WEAVE.carbonMatte[1]),
  )

  const PYL_Y0 = 0.56,
    PYL_Y1 = 0.762
  const PYL_Z0 = -0.7,
    PYL_Z1 = -0.764
  const rows: VerticalRow[] = []
  const steps = D.extras ? 8 : 3
  for (let k = 0; k <= steps; k++) {
    const t = k / steps
    rows.push({
      y: PYL_Y0 + t * (PYL_Y1 - PYL_Y0),
      ring: strutRing(
        D.extras ? 14 : 8,
        PYL_Z0 + t * (PYL_Z1 - PYL_Z0),
        0.21 - t * 0.096,
        0.056 - t * 0.026,
      ),
    })
  }
  parts.push(verticalLoft(rows))

  if (D.extras) {
    const fillet: VerticalRow[] = []
    const fsteps = D.extras ? 6 : 2
    for (let k = 0; k <= fsteps; k++) {
      const t = k / fsteps
      const flare = Math.pow(1 - t, 1.8)
      fillet.push({
        y: PYL_Y0 + t * 0.076,
        ring: strutRing(
          D.extras ? 14 : 8,
          PYL_Z0 - t * 0.024,
          0.21 + flare * 0.146,
          0.056 + flare * 0.086,
        ),
      })
    }
    parts.push(verticalLoft(fillet))

    const collar = new THREE.SphereGeometry(0.038, 12, 8)
    collar.scale(0.66, 0.72, 1.5)
    collar.translate(0, 0.744, -0.756)
    parts.push(matteUV(collar))
  }

  for (const side of [-1, 1]) {
    const m = plateGeometry(
      [
        [0.132, 0.452],
        [0.284, 0.47],
        [0.286, 0.56],
        [0.18, 0.556],
        [0.126, 0.52],
      ],
      0.052,
      { curveSegments: 2 },
    )
    m.translate(side * 0.348, 0, 0)
    parts.push(matteUV(m))
    const boss = new THREE.CylinderGeometry(
      0.026,
      0.03,
      0.052,
      D.extras ? 12 : 6,
    )
    boss.rotateZ(Math.PI / 2)
    boss.translate(side * 0.348, 0.512, 0.216)
    parts.push(matteUV(boss))
  }
  return mergeGeometries(parts)
}
