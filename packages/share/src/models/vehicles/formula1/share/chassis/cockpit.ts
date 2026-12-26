import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { tube } from '../parts'
import { loft, mergeGeometries } from '../../../../../lib/models/geometry'
import {
  HUB_Z,
  STEERING_WHEEL_SCALE,
  WHEEL_CENTER,
  WHEEL_TILT,
} from '../steering/geometry'
import type { BodySpec } from './body'
import {
  TOW_TILE,
  WEAVE,
  bodySection,
  bodyUV,
  loftSolid,
  matteUV,
  plateGeometry,
  stationAt,
} from './geometry'

// The painted shell, carbon lip and liner all use the same cut edge.
export function buildCockpit(D: BodySpec) {
  const opening = [
    [-0.726, 0.109],
    [-0.702, 0.165],
    [-0.64, 0.207],
    [-0.53, 0.239],
    [-0.35, 0.254],
    [-0.18, 0.256],
    [-0.055, 0.239],
    [0.032, 0.215],
    [0.085, 0.163],
  ]
  const front = D.tub.filter((st) => st.z < opening[0][0])
  const back = D.tub.filter((st) => st.z > opening[opening.length - 1][0])
  const count = D.low ? 8 : D.extras ? 48 : 16
  const right = count / 8,
    left = 3 * right
  const rows = opening.map(([z, width]) => {
    const st = stationAt(D.tub, z)
    const ring = bodySection(count, st)
    const n = st.nTop!
    const angle = Math.acos((width / st.hw) ** (n / 2))
    const mid = (st.yTop + st.yBot) / 2
    for (let i = 0; i <= count / 2; i++) {
      const k = Math.min(i, count / 2 - i)
      const x =
        k <= right
          ? st.hw * Math.cos((angle * k) / right) ** (2 / n)
          : width * (2 - k / right)
      const y = mid + (st.yTop - mid) * (1 - (x / st.hw) ** n) ** (1 / n)
      ring[i].set(i <= count / 4 ? x : -x, y, z)
    }
    return ring
  })
  const shell = loftSolid(
    [
      ...front.map((st) => bodySection(count, st)),
      ...rows,
      ...back.map((st) => bodySection(count, st)),
    ],
    { closed: true },
  )
  // Each loft cell has two triangles. Keep the end caps after the last row.
  const indices = shell.getIndex()!.array
  const faces: number[] = []
  let start = 0
  for (let row = front.length; row < front.length + rows.length - 1; row++) {
    const offset = row * count
    for (let i = start; i < (offset + right) * 6; i++) faces.push(indices[i])
    start = (offset + left) * 6
  }
  for (let i = start; i < indices.length; i++) faces.push(indices[i])
  shell.setIndex(faces)
  shell.computeVertexNormals()

  const edge = [
    ...rows.map((r) => r[right]).reverse(),
    ...rows[0].slice(right + 1, left),
    ...rows.map((r) => r[left]),
    ...rows[rows.length - 1].slice(right + 1, left).reverse(),
  ]
  const inset = (scale: number, y: number) =>
    edge.map(
      (p) => new THREE.Vector3(p.x * scale, y, (p.z + 0.32) * scale - 0.32),
    )
  const liner = loft(
    [edge, inset(0.985, 0.535), inset(0.88, 0.35), inset(0.69, 0.235)],
    { closed: true },
  )
  const base = new THREE.BoxGeometry(0.38, 0.036, 0.64).translate(
    0,
    0.22,
    -0.32,
  )
  const well = mergeGeometries([liner, base])
  const positions = well.attributes.position
  const colors = new Float32Array(positions.count * 3)
  const floorTone = new THREE.Color(0x050609)
  const rimTone = new THREE.Color(0x242730)
  const tone = new THREE.Color()
  for (let i = 0; i < positions.count; i++) {
    const light = THREE.MathUtils.smoothstep(positions.getY(i), 0.35, 0.62)
    tone.lerpColors(floorTone, rimTone, light).toArray(colors, i * 3)
  }
  well.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  if (D.low)
    return {
      shell: bodyUV(shell),
      well,
      trim: undefined,
      carbon: undefined,
      fittings: undefined,
    }
  const rimPath = new THREE.CatmullRomCurve3(edge, true)
  const radius = 0.015
  const rim = new THREE.TubeGeometry(
    rimPath,
    D.extras ? 144 : 64,
    radius,
    D.extras ? 16 : 8,
    true,
  )
  // Keep the tube's longitudinal and circumferential UVs. Snap both loops
  // to whole tiles so the weave also meets across the closing seams.
  const [tileU, tileV] = WEAVE.carbonMatte
  const repeats = (length: number) =>
    Math.max(1, Math.round(length / TOW_TILE)) * TOW_TILE
  const uScale = repeats(rimPath.getLength()) / tileU
  const vScale = repeats(2 * Math.PI * radius) / tileV
  const uv = rim.attributes.uv
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) * uScale, uv.getY(i) * vScale)
  const backrest = plateGeometry(
    [
      [-0.232, 0.232],
      [-0.211, 0.297],
      [-0.186, 0.345],
      [-0.154, 0.384],
      [-0.099, 0.452],
      [-0.052, 0.504],
      [-0.04, 0.54],
      [-0.004, 0.54],
      [-0.064, 0.437],
      [-0.176, 0.232],
    ],
    0.28,
    { bevel: 0.014 },
  )
  const headrest = new THREE.CapsuleGeometry(0.084, 0.28, 3, 12)
  headrest
    .rotateZ(Math.PI / 2)
    .scale(1, 1.3, 0.88)
    .translate(0, 0.565, 0.022)
  const pads = [-1, 1].map((side) =>
    new THREE.CapsuleGeometry(0.037, 0.094, 3, 10)
      .rotateX(Math.PI / 2)
      .scale(1, 1.5, 1)
      .translate(side * 0.214, 0.63, -0.017),
  )
  const dash = (
    D.extras
      ? new RoundedBoxGeometry(0.326, 0.136, 0.058, 2, 0.012)
      : new THREE.BoxGeometry(0.32, 0.133, 0.058)
  ).translate(0, 0.514, -0.69)
  const columnLength = 0.05
  const column = new THREE.CylinderGeometry(0.012, 0.02, columnLength, 16)
    .rotateX(Math.PI / 2)
    .translate(0, 0, HUB_Z * STEERING_WHEEL_SCALE - columnLength / 2)
    .rotateX(WHEEL_TILT)
    .translate(WHEEL_CENTER.x, WHEEL_CENTER.y, WHEEL_CENTER.z)
  return {
    shell: bodyUV(shell),
    well,
    fittings: D.extras
      ? buildCockpitFittings(rows.map((row) => row[right]))
      : undefined,
    carbon: rim,
    trim: mergeGeometries([backrest, headrest, ...pads, dash, column]),
  }
}

// Static cockpit fittings share the chassis materials and stay clear of the
// turning grips. The switch banks face up and in towards the driver's eyes.
function buildCockpitFittings(rim: THREE.Vector3[]) {
  const panels: THREE.BufferGeometry[] = []
  const metal: THREE.BufferGeometry[] = []
  const caps: THREE.BufferGeometry[] = []
  const trim: THREE.BufferGeometry[] = []
  // Reinforce the steering column mount where it meets the bulkhead.
  panels.push(
    new RoundedBoxGeometry(0.25, 0.108, 0.012, 2, 0.005).translate(
      0,
      0.518,
      -0.659,
    ),
  )
  const collar = (r: number, d: number, z: number, n = 24) =>
    new THREE.CylinderGeometry(r, r, d, n)
      .rotateX(Math.PI / 2)
      .translate(0, 0.522, z)
  metal.push(collar(0.044, 0.008, -0.65, 8))
  trim.push(collar(0.033, 0.012, -0.643))
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3
    metal.push(
      collar(0.003, 0.006, -0.644, 6).translate(
        0.037 * Math.cos(angle),
        0.037 * Math.sin(angle),
        0,
      ),
    )
  }

  for (const side of [-1, 1]) {
    // Run the recessed seal and its fasteners along the actual tub opening.
    const rail = rim
      .slice(1, 6)
      .map((p) => [side * (p.x - 0.008), p.y - 0.025, p.z])
    trim.push(tube(rail, 0.008, 28, 8))
    // The clamps straddle the seal and meet the shell at the outside edge.
    const path = new THREE.CatmullRomCurve3(
      rail.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    )
    for (const t of [0.2, 0.32, 0.45, 0.58, 0.71]) {
      const point = path.getPointAt(t)
      const tangent = path.getTangentAt(t)
      const seat = (g: THREE.BufferGeometry) =>
        g
          .rotateY(Math.atan2(tangent.x, tangent.z))
          .translate(point.x, point.y, point.z)
      metal.push(seat(new RoundedBoxGeometry(0.024, 0.022, 0.014, 1, 0.003)))
      panels.push(
        seat(
          new THREE.CylinderGeometry(0.005, 0.005, 0.003, 8)
            .rotateZ(Math.PI / 2)
            .translate(-side * 0.012, 0, 0),
        ),
      )
      trim.push(
        seat(
          new THREE.CylinderGeometry(0.0024, 0.0024, 0.002, 6)
            .rotateZ(Math.PI / 2)
            .translate(-side * 0.013, 0, 0),
        ),
      )
    }

    // Recessed vents in the sloping returns of the instrument panel.
    const vent = (g: THREE.BufferGeometry) =>
      g
        .rotateX(-0.21)
        .rotateY(-side * 0.62)
        .translate(side * 0.169, 0.545, -0.644)
    panels.push(vent(new RoundedBoxGeometry(0.078, 0.064, 0.026, 2, 0.008)))
    trim.push(
      vent(
        new RoundedBoxGeometry(0.061, 0.046, 0.008, 1, 0.004).translate(
          0,
          0,
          0.011,
        ),
      ),
    )
    for (let i = -2; i <= 2; i++) {
      metal.push(
        vent(
          new THREE.BoxGeometry(0.058, 0.002, 0.009)
            .rotateX(0.45)
            .translate(0, i * 0.008, 0.018),
        ),
      )
    }
    for (const x of [-0.032, 0.032]) {
      for (const y of [-0.025, 0.025]) {
        metal.push(
          vent(
            new THREE.CylinderGeometry(0.0026, 0.003, 0.003, 6)
              .rotateX(Math.PI / 2)
              .translate(x, y, 0.013),
          ),
        )
      }
    }
    // An identification band at the crimp, picked out in the team's accent.
    caps.push(
      new THREE.CylinderGeometry(0.0092, 0.0092, 0.003, 12)
        .rotateX(Math.PI / 2)
        .rotateY(side * 0.35)
        .translate(side * 0.198, 0.54, -0.593),
    )
    // Twin harness branches disappear under the padded rim behind the switches.
    for (const offset of [0, 0.008]) {
      trim.push(
        tube(
          [
            [side * 0.188, 0.536 + offset, -0.624],
            [side * 0.199, 0.536 + offset, -0.59],
            [side * 0.214, 0.548 + offset, -0.55],
            [side * 0.23, 0.552 + offset, -0.482],
            [side * 0.242, 0.556 + offset, -0.359],
          ],
          0.0036,
          20,
          6,
        ),
      )
    }
    metal.push(
      new THREE.CylinderGeometry(0.009, 0.009, 0.012, 10)
        .rotateX(Math.PI / 2)
        .rotateY(side * 0.35)
        .translate(side * 0.199, 0.54, -0.59),
    )
    for (const y of [0.484, 0.548]) {
      panels.push(
        new RoundedBoxGeometry(0.069, 0.026, 0.009, 1, 0.004).translate(
          side * 0.086,
          y,
          -0.652,
        ),
      )
      for (const x of [0.062, 0.11]) {
        metal.push(
          new THREE.CylinderGeometry(0.004, 0.004, 0.005, 6)
            .rotateX(Math.PI / 2)
            .translate(side * x, y, -0.646),
        )
      }
    }
    const bank = (part: THREE.BufferGeometry) =>
      part
        .rotateZ(side * 0.78)
        .rotateY(side * 0.18)
        .translate(side * 0.218, 0.538, -0.477)
    trim.push(
      bank(
        new RoundedBoxGeometry(0.052, 0.038, 0.15, 1, 0.006).translate(
          0,
          -0.026,
          0,
        ),
      ),
    )
    panels.push(bank(new RoundedBoxGeometry(0.058, 0.034, 0.16, 2, 0.007)))
    for (const z of [-0.069, 0.069]) {
      for (const x of [-0.019, 0.019]) {
        metal.push(
          bank(
            new THREE.CylinderGeometry(0.003, 0.0036, 0.002, 6).translate(
              x,
              0.017,
              z,
            ),
          ),
        )
      }
    }
    for (const z of [-0.044, 0, 0.044]) {
      trim.push(
        bank(
          new THREE.CylinderGeometry(0.011, 0.013, 0.006, 12).translate(
            0,
            0.019,
            z,
          ),
        ),
      )
      metal.push(
        bank(
          new THREE.CylinderGeometry(0.007, 0.008, 0.005, 6).translate(
            0,
            0.024,
            z,
          ),
        ),
      )
      const toggle = new THREE.CylinderGeometry(0.003, 0.002, 0.016, 8)
        .rotateX(z === 0 ? -0.35 : 0.35)
        .translate(0, 0.033, z)
      metal.push(bank(toggle))
      caps.push(
        bank(
          new THREE.CylinderGeometry(0.004, 0.0035, 0.008, 10)
            .translate(0, 0.009, 0)
            .rotateX(z === 0 ? -0.35 : 0.35)
            .translate(0, 0.033, z),
        ),
      )
    }
    // A threaded bulkhead connector and rubber strain relief at the dash.
    metal.push(
      new THREE.CylinderGeometry(0.016, 0.016, 0.009, 6)
        .rotateX(Math.PI / 2)
        .translate(side * 0.135, 0.51, -0.658),
    )
    trim.push(
      new THREE.CylinderGeometry(0.009, 0.012, 0.018, 12)
        .rotateX(Math.PI / 2)
        .translate(side * 0.135, 0.51, -0.645),
    )
    // The loom follows the tub underneath the switch bank.
    for (const y of [0.475, 0.486]) {
      trim.push(
        tube(
          [
            [side * 0.135, 0.51, -0.642],
            [side * 0.175, y, -0.604],
            [side * 0.204, y, -0.482],
            [side * 0.219, y, -0.32],
            [side * 0.217, y + 0.024, -0.19],
            [side * 0.222, 0.55, -0.107],
          ],
          0.005,
          24,
          6,
        ),
      )
    }
    for (const [x, z] of [
      [0.204, -0.482],
      [0.219, -0.32],
    ]) {
      metal.push(
        new RoundedBoxGeometry(0.029, 0.026, 0.009, 1, 0.003).translate(
          side * (x + 0.007),
          0.481,
          z,
        ),
      )
    }
    trim.push(
      new RoundedBoxGeometry(0.048, 0.088, 0.22, 2, 0.021).translate(
        side * 0.238,
        0.54,
        -0.25,
      ),
    )
    for (const z of [-0.325, -0.178]) {
      metal.push(
        new THREE.CylinderGeometry(0.005, 0.005, 0.004, 8)
          .rotateZ(Math.PI / 2)
          .translate(side * 0.214, 0.551, z),
      )
    }
  }
  for (const [offset, radius] of [
    [0.008, 0.022],
    [0.028, 0.019],
  ]) {
    metal.push(
      new THREE.CylinderGeometry(radius, radius, 0.009, 24)
        .rotateX(Math.PI / 2)
        .translate(0, 0, HUB_Z * STEERING_WHEEL_SCALE - offset)
        .rotateX(WHEEL_TILT)
        .translate(WHEEL_CENTER.x, WHEEL_CENTER.y, WHEEL_CENTER.z),
    )
  }
  return {
    caps: mergeGeometries(caps),
    panels: matteUV(mergeGeometries(panels)),
    metal: mergeGeometries(metal),
    trim: mergeGeometries(trim),
  }
}
