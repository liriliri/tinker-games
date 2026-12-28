import {
  CircleGeometry,
  CubicBezierCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  TorusGeometry,
  Vector3,
} from 'three'
import { batch, skin } from './geometry'
import { frontLampLens, rearLampLens } from './lights'
import { lensMaterial } from './materials/lampMaterial'
import { tyreGeometry } from './tyre'
import type {
  BoxFn,
  Dimensions,
  LineFn,
  PanelFn,
  Point,
  SampleFn,
} from './types'

export interface SidesInput {
  d: Dimensions
  van: boolean
  suv: boolean
  half: number
  width: number
  axles: number[]
  arch: number
  span: number
  handles: number[]
  front: number
  root: Group
  tyre: MeshStandardMaterial
  paint: MeshPhysicalMaterial
  trim: MeshStandardMaterial
  alloy: MeshStandardMaterial
  headlamp: MeshStandardMaterial
  taillamp: MeshStandardMaterial
  stopLight: MeshStandardMaterial
  dark: MeshStandardMaterial
  lining: MeshStandardMaterial
  reflector: MeshStandardMaterial
  steel: MeshStandardMaterial
  well: number
  amber: MeshStandardMaterial
  cabin: Point[][]
  roofEnd: number
  sample: SampleFn
  outerX: (y: number, z: number) => number
  surfaceX: (z: number, y: number) => number
  panel: PanelFn
  mid: number
  grilleY: number
  pipeY: number
  mufflerZ: number
  box: BoxFn
  line: LineFn
  chassis: Group
  anchors: Record<string, Group>
  wheels: Group[]
}

// Match the adjoining rows' edge directions through the wrap.
function lampCorner(
  face: [Point, Point][],
  wing: [Point, Point][],
  sideTangent?: Vector3,
) {
  const previous = face[face.length - 2]
  const curves = face[face.length - 1].map((point, edge) => {
    const start = new Vector3(...point)
    const end = new Vector3(...wing[0][edge])
    const frontTangent = start.clone().sub(new Vector3(...previous[edge]))
    const wingTangent = sideTangent ?? new Vector3(...wing[1][edge]).sub(end)
    const handleX = (end.x - start.x) / 3
    return new CubicBezierCurve3(
      start,
      start.clone().addScaledVector(frontTangent, handleX / frontTangent.x),
      end.clone().addScaledVector(wingTangent, -handleX / wingTangent.x),
      end,
    )
  })
  return Array.from({ length: 7 }, (_, i): [Point, Point] => {
    const t = (i + 1) / 8
    return [curves[0].getPoint(t).toArray(), curves[1].getPoint(t).toArray()]
  })
}

export function buildSides(ctx: SidesInput) {
  const {
    d,
    van,
    suv,
    half,
    width,
    axles,
    arch,
    span,
    handles,
    front,
    root,
    tyre,
    paint,
    trim,
    alloy,
    headlamp,
    taillamp,
    stopLight,
    dark,
    lining,
    steel,
    well,
    amber,
    cabin,
    roofEnd,
    sample,
    outerX,
    surfaceX,
    panel,
    mid,
    grilleY,
    pipeY,
    mufflerZ,
    box,
    line,
    chassis,
    anchors,
    wheels,
  } = ctx

  const rimRadius = d.radius * (van ? 0.59 : suv ? 0.64 : 0.69)
  const sharedTyre = tyreGeometry(d.radius, rimRadius, suv ? 20 : van ? 21 : 22)

  const lampY = d.belt - 0.17
  const rise = van ? 0.005 : suv ? 0.018 : 0.047
  const inner = van ? 0.394 : suv ? 0.335 : 0.286

  const cornerX = width - 0.14
  const faceEnd = cornerX - 0.024
  const upperY = 0.044 + rise * 0.61
  const lowerY = -0.056 + rise
  const aspect = (faceEnd - inner) / (0.111 + rise * 0.61)
  const frontLensMaterial = lensMaterial('front', aspect, van ? 2 : 3)
  const rearLensMaterial = lensMaterial(van ? 'vertical' : 'rear', 1, 0)
  const lampMeshes: Mesh[] = []
  for (const side of [-1, 1]) {
    const x = side * width

    const windowEnd = van ? 20 : 24
    // Frame each movable pane separately along both pillar edges.
    for (let column = 19; column < windowEnd; column++) {
      line(
        dark,
        0.007,
        cabin.slice(3, 12).map((ring) => {
          const [x, y, z] = ring[column]
          return [side * (x + 0.002), y, z]
        }),
      )
    }
    for (const row of [2, 12]) {
      const edge = cabin[row]
        .slice(18, windowEnd + 1)
        .map(([w, y, z]): Point => [side * (w + 0.003), y, z])
      line(dark, 0.012, edge)
      if (!van && row === 2)
        line(
          alloy,
          0.005,
          edge.map(([x, y, z]) => [x + side * 0.009, y - 0.007, z]),
        )
    }
    for (const column of [18, windowEnd]) {
      line(
        dark,
        0.011,
        cabin
          .slice(2, 13)
          .map((ring) => [
            side * ring[column][0],
            ring[column][1],
            ring[column][2],
          ]),
      )
    }
    box(
      root,
      amber,
      0.016,
      0.027,
      0.104,
      x * 0.999,
      d.belt - 0.18,
      -axles[1] + arch + 0.12,
    )
    box(
      root,
      taillamp,
      0.19,
      0.03,
      0.025,
      side * 0.644,
      d.clearance + 0.071,
      half + 0.042,
    )
    if (van) {
      for (const y of [d.belt + 0.14, d.roof - 0.24])
        box(root, steel, 0.083, 0.046, 0.044, side * 0.715, y, half - 0.156)
    } else {
      line(steel, 0.026, [
        [side * 0.283, pipeY, mufflerZ],
        [side * 0.41, pipeY, mufflerZ + 0.024],
        [side * 0.56, pipeY, half - 0.148],
        [side * 0.58, pipeY, half - 0.046],
      ])
      // Round the stainless lip back towards a recessed, dark bore.
      const tip = [
        [0.42, -0.115],
        [0.93, -0.038],
        [1, 0.048],
        [0.98, 0.067],
        [0.86, 0.067],
        [0.82, 0.059],
        [0.82, 0.042],
      ]
      const rings = tip.map(([scale, depth]) =>
        sample(31, (t) => (t * 31 * Math.PI) / 16).map((angle): Point => {
          const rounded = (n: number) => Math.sign(n) * Math.abs(n) ** 0.55
          return [
            side * 0.58 + scale * 0.077 * rounded(Math.sin(angle)),
            d.clearance + 0.041 + scale * 0.036 * rounded(Math.cos(angle)),
            half + depth,
          ]
        }),
      )
      root.add(
        skin(
          rings,
          [dark, steel, alloy],
          (row) => (row < 2 ? 1 : row < 5 ? 2 : 0),
          true,
        ),
      )
    }

    // The lens texture supplies the dark rim around the continuous surface.
    const frontFace = sample(16, (t): [Point, Point] => {
      const z = front - 0.033
      const lower = t < 0.21
        ? MathUtils.lerp(inner + 0.018, inner + 0.101, t / 0.21)
        : MathUtils.lerp(inner + 0.101, faceEnd, (t - 0.21) / 0.79)
      const bottom = t < 0.21
        ? MathUtils.lerp(-0.025, -0.067, t / 0.21)
        : MathUtils.lerp(-0.067, lowerY, (t - 0.21) / 0.79)
      return [
        [side * lower, lampY + bottom, z],
        [side * MathUtils.lerp(inner, faceEnd, t), lampY + MathUtils.lerp(0.044, upperY, t), z],
      ]
    })
    const cornerY = lampY + rise * 0.66
    const sideFace = sample(16, (t): [Point, Point] => {
      const distance = 0.31 * t
      const x = width - 0.14 * (1 - distance / 0.34) ** 3 + 0.023
      const y = cornerY + 0.036 * t
      const h = 0.04 * (1 - 0.78 * t ** 2)
      const z = front + distance
      return [[side * x, y - h, z], [side * x, y + h, z]]
    })

    const sideTangent = new Vector3(side * 0.42 * 0.31 / 0.34, 0.036, 0.31)
    const wingFace = [...lampCorner(frontFace, sideFace, sideTangent), ...sideFace]
    lampMeshes.push(frontLampLens(frontFace, wingFace, side, frontLensMaterial))
    const vent = van ? 0.646 : suv ? 0.667 : 0.59
    panel(
      dark,
      front - 0.019,
      grilleY,
      [
        [vent, 0.076],
        [0.747, 0.116],
        [0.725, -0.099],
        [vent - 0.011, -0.083],
      ],
      0.032,
      0.007,
      side,
    )
    for (const offset of [-0.046, 0, 0.046])
      box(
        root,
        suv ? headlamp : trim,
        0.72 - vent,
        0.012,
        0.019,
        (side * (vent + 0.72)) / 2,
        grilleY + offset,
        front - 0.029,
      )
    const rearY = d.belt - (van ? 0.15 : 0.148)
    const rearZ = half + (van ? 0.036 : 0.029)
    const rearFaceEnd = cornerX - 0.024
    const rearInner = van ? 0.691 : suv ? 0.364 : 0.172
    const rearLower = van ? -0.193 : -0.061
    const rearUpper = van ? 0.193 : 0.062
    const rearFace = sample(van ? 5 : 16, (t): [Point, Point] => [
      [
        side * MathUtils.lerp(rearInner + (van ? 0 : 0.075), rearFaceEnd, t),
        rearY + MathUtils.lerp(van ? rearLower : -0.054, rearLower, t),
        rearZ,
      ],
      [
        side * MathUtils.lerp(rearInner, rearFaceEnd, t),
        rearY + MathUtils.lerp(van ? rearUpper : 0.02, rearUpper, t),
        rearZ,
      ],
    ])
    const rearWing = sample(van ? 8 : 12, (t): [Point, Point] => {
      const distance = (van ? 0.15 : 0.28) * t
      const x = side * (width - 0.14 * (1 - distance / 0.34) ** 3 + 0.023)
      const z = half - distance
      const taper = t * t
      return [
        [x, rearY + MathUtils.lerp(rearLower, van ? -0.115 : 0.013, taper), z],
        [x, rearY + MathUtils.lerp(rearUpper, van ? 0.115 : 0.039, taper), z],
      ]
    })
    lampMeshes.push(rearLampLens(
      [...rearFace, ...lampCorner(rearFace, rearWing), ...rearWing],
      van,
      side,
      rearLensMaterial,
    ))
    if (van) {
      for (const z of [0.094, axles[1] - arch - 0.03]) {
        line(
          trim,
          0.005,
          cabin
            .slice(1, 13)
            .map((ring) => [side * ring[20][0], ring[20][1], z]),
        )
      }
      box(
        root,
        trim,
        0.022,
        0.029,
        1.083,
        side * (width - 0.067),
        d.belt + 0.086,
        1.69,
      )
    }

    // Follow the same cubic corner taper as the fender. Cross sections
    // turn from the end panel onto the side, narrowing towards the wheel.
    for (const end of [-1, 1]) {
      const path = (length: number): Point[] => {
        const turn: Point[] = [
          [0.71, 0, half + 0.019],
          [width - 0.15, 0, half + 0.013],
        ]
        for (let i = 0; i <= 16; i++) {
          const distance = (length * i) / 16
          const taper = Math.max(0, 1 - distance / 0.34)
          turn.push([
            width - 0.14 * taper ** 3 + 0.004,
            distance / length,
            half - distance,
          ])
        }
        return turn
      }
      function wrap(
        material: MeshStandardMaterial,
        length: number,
        base: number,
        thickness: number,
        lift: number,
        inset: number,
      ) {
        const rings = path(length).map(([x, t, z]): Point[] => {
          const a = Math.min(1, t * 5)
          const y = base + lift * t
          const h = thickness * (1 - (material === trim ? 0.25 : 0.78) * t ** 2)
          const corner = side * (x - inset * a)
          const face = end * (z - inset * (1 - a))
          const dx = side * a * 0.016
          const dz = end * (1 - a) * 0.016
          return [
            [corner - dx, y - h, face - dz],
            [corner - dx, y + h, face - dz],
            [corner + dx * 0.5, y + h * 0.87, face + dz * 0.5],
            [corner + dx * 0.5, y - h * 0.87, face + dz * 0.5],
          ]
        })
        if (side === end) rings.reverse()
        root.add(skin(rings, [material], () => 0))
      }
      const skirt = van ? 0.085 : suv ? 0.069 : 0.051
      wrap(
        trim,
        half - axles[1] - arch - 0.04,
        d.clearance + skirt,
        skirt,
        -0.012,
        0.008,
      )
      if (end < 0)
        wrap(dark, 0.31, lampY + rise * 0.66, 0.049, 0.036, 0.002)
    }
    if (!van) {
      for (const lateral of [0.39, 0.684]) {
        const y = mid - 0.041
        const sensor = new Mesh(new TorusGeometry(0.016, 0.0035, 6, 16), dark)
        sensor.position.set(side * lateral, y, half + 0.002)
        root.add(sensor)
      }
      if (suv) {
        box(
          root,
          steel,
          0.123,
          0.034,
          0.021,
          side * 0.676,
          d.clearance + 0.133,
          half + 0.039,
        )
        box(
          root,
          trim,
          0.085,
          0.051,
          0.027,
          side * 0.673,
          d.clearance + 0.102,
          front - 0.038,
        )
        for (let i = 0; i < 3; i++) {
          const z = -0.62 + i * 0.065
          line(
            alloy,
            0.008,
            [0.213, 0.294].map((rise, j): Point => [
              side * outerX(d.clearance + rise, z + 0.044 * j),
              d.clearance + rise,
              z + 0.044 * j,
            ]),
          )
        }
      }
    } else {
      for (const level of [5, 8]) {
        const [w, y] = cabin[level][21]
        box(root, steel, 0.014, 0.014, 1.39, side * w, y, 1.19)
      }
      for (const z of [0.52, 1.9]) {
        box(
          root,
          trim,
          0.041,
          0.067,
          0.054,
          side * (width - 0.064),
          d.belt + 0.089,
          z,
        )
        box(
          root,
          dark,
          0.025,
          0.065,
          0.038,
          side * (width - 0.087),
          d.belt + 0.477,
          z,
        )
      }
      const rearGlass = new MeshPhysicalMaterial({
        color: 0x132430,
        roughness: 0.18,
        clearcoat: 1,
      })
      rearGlass.userData.finish = 1
      const pane = cabin.slice(4, 10).map((ring) => {
        const face = ring
          .slice(28, 35)
          .map(([x, y, z]): Point => [side * x, y, z + 0.014])
        return [
          ...face,
          ...face
            .slice()
            .reverse()
            .map(([x, y, z]): Point => [x, y, z - 0.021]),
        ]
      })
      if (side < 0) pane.reverse()
      root.add(
        skin(pane, [trim, rearGlass], (row, i) =>
          row > 0 && row < 4 && i < 6 ? 1 : 0,
        ),
      )
      line(dark, 0.011, [
        [side * 0.15, d.belt + 0.164, half - 0.085],
        [side * 0.37, d.belt + 0.178, half - 0.095],
        [side * 0.52, d.belt + 0.184, half - 0.11],
      ])
    }
    if (side > 0) {
      const fuelZ = axles[1] + arch + 0.047
      const outline = sample(32, (t) => t * Math.PI * 2).map((angle): Point => {
        const y = d.belt - 0.192 + 0.059 * Math.sin(angle)
        const z = fuelZ + 0.086 * Math.cos(angle)
        return [outerX(y, z) + 0.002, y, z]
      })
      line(trim, 0.004, outline)
    }
    const mirror = d.windshield + 0.085
    box(root, trim, 0.19, 0.042, 0.062, x * 0.97, d.belt + 0.107, mirror)
    box(root, paint, 0.205, 0.102, 0.138, x * 1.077, d.belt + 0.163, mirror)
    box(
      root,
      alloy,
      0.166,
      0.073,
      0.02,
      x * 1.077,
      d.belt + 0.163,
      mirror + 0.067,
    )
    if (!van)
      box(
        root,
        amber,
        0.111,
        0.012,
        0.015,
        x * 1.088,
        d.belt + 0.164,
        mirror - 0.067,
      )
    if (!van)
      line(suv ? trim : alloy, suv ? 0.026 : 0.016, [
        [x * 0.63, d.roof - 0.103, d.windshield + 0.2],
        [x * 0.63, d.roof + 0.006, d.windshield + 0.45],
        [x * 0.63, d.roof + 0.006, roofEnd - 0.27],
        [x * 0.63, d.roof - 0.108, roofEnd - 0.04],
      ])

    box(
      root,
      trim,
      0.072,
      suv ? 0.119 : 0.068,
      span * 2,
      x * 0.968,
      d.clearance + 0.055,
      0,
    )

    for (const z of handles) {
      const y = d.belt - 0.105
      const x = side * surfaceX(z, y)
      box(root, dark, 0.016, 0.048, 0.175, x, y, z)
      box(
        root,
        van ? trim : alloy,
        0.029,
        0.024,
        0.152,
        x + side * 0.014,
        y + 0.006,
        z,
      )
    }
    for (const [index, z] of axles.entries()) {
      const lip = sample(24, (t) => Math.PI * t).map((angle): Point => [
        side *
          outerX(d.radius + arch * Math.sin(angle), z + arch * Math.cos(angle)),
        d.radius + arch * Math.sin(angle),
        z + arch * Math.cos(angle),
      ])
      lip.unshift([x * 0.97, d.clearance + 0.032, z + arch + 0.016])
      lip.push([x * 0.97, d.clearance + 0.032, z - arch - 0.016])
      line(suv ? trim : paint, suv ? 0.034 : 0.019, lip)

      const rim = d.radius * (van ? 0.59 : suv ? 0.64 : 0.69)
      const centre = side * (width - 0.127)
      const wellX = side * well
      const carrierX = centre - side * 0.153
      const shaft = new Mesh(
        new CylinderGeometry(0.038, 0.038, 0.239, 20),
        steel,
      )
      shaft.rotation.z = Math.PI / 2
      shaft.position.set(centre - side * 0.203, d.radius, z)
      root.add(shaft)
      box(root, trim, 0.056, 0.173, 0.074, carrierX, d.radius, z)
      for (const direction of [-1, 1]) {
        line(steel, 0.017, [
          [wellX, d.radius - 0.069, z + direction * 0.156],
          [carrierX, d.radius - 0.064, z],
        ])
      }
      const strutX = centre - side * 0.254
      line(steel, 0.024, [
        [carrierX, d.radius + 0.039, z],
        [strutX, d.radius + 0.143, z],
        [strutX, d.radius + arch - 0.025, z],
      ])
      const spring = sample(32, (t) => t * Math.PI * 8).map((angle): Point => [
        strutX + 0.036 * Math.cos(angle),
        d.radius + 0.165 + ((arch - 0.205) * angle) / (8 * Math.PI),
        z + 0.036 * Math.sin(angle),
      ])
      line(trim, 0.006, spring)
      const corner = `${index === 0 ? 'front' : 'rear'}${side < 0 ? 'Left' : 'Right'}`
      const knuckle = new Group()
      knuckle.name = corner + 'Knuckle'
      knuckle.position.set(centre, d.radius, z)
      chassis.add(knuckle)
      anchors[knuckle.name] = knuckle
      // The caliper turns with the hub but does not follow the rotor's spin.
      const caliper = box(
        knuckle,
        van ? steel : taillamp,
        0.032,
        rim * 0.54,
        0.064,
        side * 0.074,
        0,
        rim * 0.68,
      )
      caliper.name = corner + 'Caliper'
      caliper.rotation.x = 0.09
      const frontWheel =
        anchors[side < 0 ? 'frontLeftWheel' : 'frontRightWheel']
      const wheel = frontWheel ? frontWheel.clone() : new Group()
      wheel.name = corner + 'Wheel'
      knuckle.add(wheel)
      anchors[wheel.name] = wheel
      wheels.push(wheel)
      if (frontWheel) continue
      function disc(
        material: MeshStandardMaterial,
        r: number,
        depth: number,
        offset: number,
        coveredBack = false,
      ) {
        const geometry = new CylinderGeometry(r, r, depth, r < 0.06 ? 16 : 36)
        if (coveredBack) {
          // Rotation maps the cylinder's top to the car's negative X side.
          const back = geometry.groups[side > 0 ? 1 : 2]
          const indices = Array.from(geometry.index!.array)
          indices.splice(back.start, back.count)
          geometry.setIndex(indices)
          geometry.clearGroups()
        }
        const mesh = new Mesh(geometry, material)
        mesh.rotation.z = Math.PI / 2
        mesh.position.x = side * offset
        wheel.add(mesh)
      }
      function ring(
        material: MeshStandardMaterial,
        r: number,
        tube: number,
        offset: number,
      ) {
        const mesh = new Mesh(
          new TorusGeometry(r, tube, tube < 0.004 ? 3 : 5, 32),
          material,
        )
        mesh.rotation.y = Math.PI / 2
        mesh.position.x = side * offset
        wheel.add(mesh)
      }

      const radius = d.radius
      const tread = new Mesh(sharedTyre.clone(), tyre)
      tread.rotation.z = Math.PI / 2
      wheel.add(tread)
      ring(trim, radius - 0.042, 0.0016, 0.119)
      ring(trim, rim + 0.019, 0.002, 0.116)
      const barrel = new Mesh(
        new CylinderGeometry(rim, rim, 0.203, 36, 1, true),
        lining,
      )
      barrel.rotation.z = Math.PI / 2
      wheel.add(barrel)
      disc(dark, rim, 0.011, -0.094)
      disc(steel, rim * 0.78, 0.019, 0.052)
      disc(trim, rim * 0.41, 0.044, 0.066, true)
      ring(alloy, rim * 0.66, 0.0015, 0.062)
      ring(steel, rim - 0.008, 0.007, 0.097)
      for (let i = 0; i < 24; i++) {
        const angle = (i * Math.PI) / 12
        // The disc face hides the back of each perforation marker.
        const hole = new Mesh(new CircleGeometry(0.005, 6), dark)
        hole.rotation.y = side * (Math.PI / 2)
        hole.position.set(
          side * 0.0635,
          rim * 0.708 * Math.sin(angle),
          rim * 0.708 * Math.cos(angle),
        )
        wheel.add(hole)
      }
      for (let i = 0; i < 5; i++) {
        const angle = (i * Math.PI * 2) / 5
        const bolt = new Mesh(
          new CylinderGeometry(0.008, 0.008, 0.016, 6),
          steel,
        )
        bolt.rotation.z = Math.PI / 2
        bolt.position.set(
          side * 0.133,
          0.042 * Math.sin(angle),
          0.042 * Math.cos(angle),
        )
        wheel.add(bolt)
      }
      ring(alloy, rim, 0.009, 0.115)
      disc(alloy, 0.054, 0.026, 0.12)
      disc(trim, 0.031, 0.022, 0.126, true)

      // A spoke has two broad faces and a narrow bevel around the outline.
      const bevel = 0.005
      const halfWidth = (van ? 0.031 : suv ? 0.029 : 0.02) / 2 - bevel
      const halfLength = (rim * 0.85) / 2 - bevel
      const outline = new Shape()
      outline.moveTo(-halfWidth, -halfLength)
      outline.lineTo(halfWidth, -halfLength)
      outline.lineTo(halfWidth, halfLength)
      outline.lineTo(-halfWidth, halfLength)
      outline.closePath()
      const spokeBlank = new ExtrudeGeometry(outline, {
        depth: 0.021 - 2 * bevel,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 1,
      })
      spokeBlank.center().rotateY(Math.PI / 2)
      const spokes = van ? 10 : suv ? 6 : 5
      for (let i = 0; i < spokes; i++) {
        const angle = (i * Math.PI * 2) / spokes
        const branches = van ? [0] : [-1, 1]
        for (const branch of branches) {
          const spoke = spokeBlank.clone()
          const positions = spoke.getAttribute('position')
          for (let j = 0; j < positions.count; j++) {
            const t = positions.getY(j) / (rim * 0.85) + 0.5
            const spread = branch * (0.007 + (suv ? 0.044 : 0.032) * t * t)
            positions.setX(
              j,
              positions.getX(j) +
                side * (0.121 - 0.017 * Math.sin(t * Math.PI)),
            )
            positions.setZ(j, positions.getZ(j) * (1.34 - 0.51 * t) + spread)
          }
          spoke.computeVertexNormals()
          const arm = new Mesh(spoke, alloy)
          arm.position.set(
            0,
            rim * 0.58 * Math.cos(angle),
            rim * 0.58 * Math.sin(angle),
          )
          arm.rotation.x = angle
          wheel.add(arm)
        }
      }
      spokeBlank.dispose()
      batch(wheel)
    }
  }
  sharedTyre.dispose()
  return lampMeshes
}
