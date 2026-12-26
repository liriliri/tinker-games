import * as THREE from 'three'
import { loft, mergeGeometries } from '../../../../../lib/models/geometry'
import { plateGeometry } from './geometry'
import { BODY_V, bodyU } from '../livery/constants'
import type { DetailSpec } from './spec'

// Plan-view outline. The side profile is set separately so the upper rails
// keep their shallow rake until they turn down into the rear mounts.
const HALO_OUTLINE: THREE.Vector3[] = [
  new THREE.Vector3(-0.352, 0, 0.216),
  new THREE.Vector3(-0.341, 0, -0.13),
  new THREE.Vector3(-0.292, 0, -0.398),
  new THREE.Vector3(-0.16, 0, -0.55),
  new THREE.Vector3(0, 0, -0.607),
  new THREE.Vector3(0.16, 0, -0.55),
  new THREE.Vector3(0.292, 0, -0.398),
  new THREE.Vector3(0.341, 0, -0.13),
  new THREE.Vector3(0.352, 0, 0.216),
]
const REAR_BEND_Z = -0.055
const REAR_MOUNT_Z = 0.216
const RAIL_RAKE = 0.055 // metres of drop per metre rearward
const HOOP_HEIGHT = 0.855
const REAR_DROP = HOOP_HEIGHT - 0.512 - RAIL_RAKE * (REAR_MOUNT_Z + 0.607)
const STAY_RAKE = 1 // metres forward per metre down

function haloProfile(n: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const ca = Math.cos(a),
      sa = Math.sin(a)
    const taper = 1 - 0.22 * Math.max(0, sa)
    pts.push(
      new THREE.Vector2(ca * (0.034 * taper), sa * (sa > 0 ? 0.028 : 0.023)),
    )
  }
  return pts
}

// Keep the profile upright to prevent twist through the bends.
function sweepHalo(
  curve: THREE.Curve<THREE.Vector3>,
  profile: readonly THREE.Vector2[],
  segments: number,
  low = false,
) {
  const up = new THREE.Vector3(0, 1, 0)
  const T = new THREE.Vector3(),
    N = new THREE.Vector3(),
    B = new THREE.Vector3()
  const sections: THREE.Vector3[][] = []
  const samples = new Set(
    Array.from({ length: segments + 1 }, (_, i) => i / segments),
  )
  // Keep the narrow nose mount resolved even on the lower detail meshes.
  const range = low ? 1 : 28
  for (let i = -range; i <= range; i++)
    samples.add(0.5 + i / (low ? 200 : 1600))
  for (const t of [...samples].sort((a, b) => a - b)) {
    const p = curve.getPointAt(t)
    curve.getTangentAt(t, T)
    const bendLength = REAR_MOUNT_Z - REAR_BEND_Z
    const bend = THREE.MathUtils.clamp((p.z - REAR_BEND_Z) / bendLength, 0, 1)
    p.y =
      HOOP_HEIGHT -
      RAIL_RAKE * (p.z + 0.607) -
      REAR_DROP * bend ** 2 * (3 - 2 * bend)
    const slope = -RAIL_RAKE - (6 * REAR_DROP * bend * (1 - bend)) / bendLength
    T.setY(slope * T.z).normalize()
    N.crossVectors(up, T).normalize()
    B.crossVectors(T, N).normalize()
    // A single rounded profile blends the stay into the hoop. A flat
    // shoulder followed by a separate fillet creates a kink in silhouette.
    const x = Math.abs(p.x)
    const stay = 0.256 / (1 + (x / 0.013) ** 4)
    const crown = Math.max(0, 1 - Math.hypot(x, 0.008) / 0.23) ** 2
    sections.push(
      profile.map((q) => {
        const underside = Math.max(0, -q.y / 0.023)
        const front = Math.max(0, q.x / 0.034)
        // Sweep the front edge down toward the stay, keeping the inner
        // edge of the cockpit opening clear.
        const fairing = 0.165 * crown * front * (1 - 0.5 * underside ** 2)
        const drop = (0.065 * crown + stay) * underside ** 2
        return new THREE.Vector3(
          p.x + N.x * q.x + B.x * q.y,
          p.y + B.y * q.y - drop - fairing * (0.24 + 0.28 * front),
          p.z + N.z * q.x + B.z * q.y - drop * STAY_RAKE - fairing,
        )
      }),
    )
  }
  // Split along the top and bottom of the section. Negative profile X
  // faces the driver, including the back of the central stay.
  const top = profile.length / 4
  const bottom = 3 * top
  const inner = sections.map((row) => row.slice(top, bottom + 1))
  const outer = sections.map((row) =>
    row.slice(bottom).concat(row.slice(0, top + 1)),
  )
  const trim = loft(inner)
  const paint = loft(outer)
  if (!low) {
    const trimNormals = trim.attributes.normal
    const paintNormals = paint.attributes.normal
    const rowWidth = bottom - top + 1
    const normal = new THREE.Vector3()
    const other = new THREE.Vector3()
    // Match the normals where the painted outer shell meets the inner trim.
    for (let row = 0; row < sections.length; row++) {
      const first = row * rowWidth
      const last = first + rowWidth - 1
      for (const trimIndex of [first, last]) {
        const paintIndex = first + last - trimIndex
        normal.fromBufferAttribute(trimNormals, trimIndex)
        other.fromBufferAttribute(paintNormals, paintIndex)
        normal.add(other).normalize()
        trimNormals.setXYZ(trimIndex, normal.x, normal.y, normal.z)
        paintNormals.setXYZ(paintIndex, normal.x, normal.y, normal.z)
      }
    }
  }
  return { trim, paint }
}

function haloCurve(): THREE.CatmullRomCurve3 {
  return new THREE.CatmullRomCurve3(HALO_OUTLINE, false, 'catmullrom', 0.5)
}

export function buildHalo(D: DetailSpec) {
  const { trim, paint } = sweepHalo(
    haloCurve(),
    haloProfile(D.low ? 4 : D.extras ? 32 : 16),
    D.arc,
    D.low,
  )
  const parts = [paint]

  if (!D.low)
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
      parts.push(m)
      const boss = new THREE.CylinderGeometry(
        0.026,
        0.03,
        0.052,
        D.extras ? 12 : 6,
      )
      boss.rotateZ(Math.PI / 2)
      boss.translate(side * 0.348, 0.512, 0.216)
      parts.push(boss)
    }
  const geometry = mergeGeometries(parts)
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  // Project onto the upper-body livery so paint bands follow the tub.
  for (let i = 0; i < position.count; i++) {
    const x = THREE.MathUtils.clamp(position.getX(i) / 0.4, -1, 1)
    uv.setXY(
      i,
      bodyU(position.getZ(i)),
      BODY_V.top - Math.asin(x) / (2 * Math.PI),
    )
  }
  return { paint: geometry, trim }
}
