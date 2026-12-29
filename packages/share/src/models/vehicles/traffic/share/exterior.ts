import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  type MeshStandardMaterial,
} from 'three'
import { lowWheel } from './lowWheel'
import { contourEnds } from './contour'
import { batch, skin } from './geometry'
import type { TrafficMaterials } from './materials/createMaterials'
import type { BoxFn, Dimensions, Point } from './types'

export function buildExterior(
  d: Dimensions,
  detail: 'medium' | 'low',
  root: Group,
  rings: Point[][],
  canopy: Mesh,
  materials: TrafficMaterials,
  box: BoxFn,
) {
  const { paint, trim, alloy, tyre, headlamp, taillamp } = materials
  const low = detail === 'low'
  const half = d.length / 2
  const width = d.width / 2
  const last = rings[0].length - 1
  // Stitch across the end panels in strips so the bumper bend has a centre line.
  const shell = skin(
    rings,
    [paint, trim],
    (_, i) => (i === last ? undefined : i === 0 || i === last - 1 ? 1 : 0),
    false,
    (points, indices, start) => {
      const rows = last / 2
      const n = low ? 4 : 12
      let previous: number[] = []
      for (let i = 0; i <= rows; i++) {
        const [x, y, z] = points[start + i]
        const row = Array.from(
          { length: n + 1 },
          (_, j) => points.push([x * (1 - (2 * j) / n), y, z]) - 1,
        )
        if (i)
          for (let j = 0; j < n; j++) {
            const a = previous[j],
              b = previous[j + 1],
              c = row[j],
              e = row[j + 1]
            indices[0].push(
              ...(start ? [a, b, c, c, b, e] : [a, c, b, c, e, b]),
            )
          }
        previous = row
      }
    },
  )
  root.add(shell)
  const mid = (d.belt + d.clearance) / 2
  const bevel = low ? 0 : 0.035
  box(
    root,
    trim,
    d.width - 0.5,
    d.radius,
    d.length - 0.22,
    0,
    d.clearance + d.radius / 2,
    0,
    0,
  )
  for (const end of [-1, 1]) {
    const z = end * half
    if (low) {
      // Follow the bumper sweep even when adaptive subdivision is disabled.
      const bumper = new Mesh(
        new BoxGeometry(d.width - 0.33, 0.105, 0.11, 3),
        trim,
      )
      bumper.position.set(0, d.clearance + 0.082, z)
      root.add(bumper)
    } else {
      box(
        root,
        trim,
        d.width - 0.33,
        0.105,
        0.11,
        0,
        d.clearance + 0.082,
        z,
        bevel,
      )
    }
    if (end < 0) {
      box(root, trim, 0.94, 0.23, 0.09, 0, mid + 0.047, z, bevel)
      for (let i = 0; i < (low ? 1 : 4); i++)
        box(root, alloy, 0.87, 0.013, 0.014, 0, mid + 0.13 - i * 0.05, z - 0.05)
    }
    box(
      root,
      alloy,
      0.41,
      0.107,
      0.028,
      0,
      mid - 0.049,
      end * (half + 0.055),
      0,
    )
    for (const side of [-1, 1]) {
      const x = side * (width - 0.31)
      box(root, trim, 0.418, 0.154, 0.116, x, d.belt - 0.203, z, bevel)
      box(
        root,
        end < 0 ? headlamp : taillamp,
        0.38,
        0.114,
        0.048,
        x,
        d.belt - 0.199,
        end * (half + 0.066),
        bevel,
      )
    }
  }
  for (const side of [-1, 1]) {
    const x = side * width
    box(
      root,
      trim,
      0.045,
      0.077,
      d.wheelbase - 2 * d.radius - 0.18,
      x * 0.977,
      d.clearance + 0.042,
      0,
      0,
    )
    box(root, trim, 0.24, 0.04, 0.07, x, d.belt + 0.064, d.windshield, 0)
    box(
      root,
      paint,
      0.17,
      0.105,
      0.136,
      x + side * 0.11,
      d.belt + 0.112,
      d.windshield,
      low ? 0 : 0.04,
    )
    for (const z of [-0.06, 0.73])
      box(root, alloy, 0.04, 0.032, 0.15, x - side * 0.01, d.belt - 0.156, z, 0)
  }
  batch(root)
  contourEnds(
    root,
    d,
    low
      ? root.children.filter((node): node is Mesh => node instanceof Mesh)
      : [shell, canopy],
  )
  const chassis = new Group()
  const sprungBody = new Group()
  sprungBody.name = 'sprungBody'
  sprungBody.position.y = d.belt * 0.6
  root.position.y = -sprungBody.position.y
  sprungBody.add(root)
  chassis.add(sprungBody)
  const steeringWheel = new Group()
  steeringWheel.name = 'steeringWheel'
  steeringWheel.position.set(-0.4, d.belt, d.windshield + 0.3)
  root.add(steeringWheel)
  const anchors: Record<string, Group> = { sprungBody, steeringWheel }
  const wheels: Group[] = []
  for (const side of [-1, 1]) {
    const wheel = new Group()
    function disc(
      material: MeshStandardMaterial,
      radius: number,
      depth: number,
      x: number,
    ) {
      const mesh = new Mesh(
        new CylinderGeometry(radius, radius, depth, 32),
        material,
      )
      mesh.rotation.z = Math.PI / 2
      mesh.position.x = side * x
      wheel.add(mesh)
    }
    if (low) {
      wheel.add(lowWheel(d.radius, side))
    } else {
      disc(tyre, d.radius, 0.212, 0)
      disc(alloy, d.radius * 0.69, 0.018, 0.107)
      disc(trim, d.radius * 0.59, 0.012, 0.115)
      disc(alloy, d.radius * 0.21, 0.014, 0.121)
      for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * 0.4
        box(
          wheel,
          alloy,
          0.022,
          d.radius * 0.52,
          0.047,
          side * 0.123,
          d.radius * 0.39 * Math.cos(angle),
          d.radius * 0.39 * Math.sin(angle),
          bevel,
        ).rotation.x = angle
      }
    }
    batch(wheel)
    for (const end of [-1, 1]) {
      const corner =
        (end < 0 ? 'front' : 'rear') + (side < 0 ? 'Left' : 'Right')
      const joint = new Group()
      joint.name = corner + 'Knuckle'
      joint.position.set(
        side * (width - 0.127),
        d.radius,
        (end * d.wheelbase) / 2,
      )
      const rim = end < 0 ? wheel : wheel.clone()
      rim.name = corner + 'Wheel'
      joint.add(rim)
      chassis.add(joint)
      anchors[joint.name] = joint
      anchors[rim.name] = rim
      wheels.push(rim)
    }
  }
  return { chassis, anchors, wheels }
}
