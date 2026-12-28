import {
  BufferGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  Vector2,
  type Group,
} from 'three'
import { noseShoulderEnd, rearPlateHalfWidth, sidePanelEnd, sidePanelStrips, skin } from './geometry'
import { lettering } from './markings'
import { createPlateMaterial } from './materials/createMaterials'
import { underbody } from './underbody'
import type { BoxFn, Dimensions, LineFn, Point, SampleFn } from './types'

export interface DetailsInput {
  d: Dimensions
  van: boolean
  suv: boolean
  half: number
  width: number
  axles: number[]
  span: number
  front: number
  root: Group
  paint: MeshPhysicalMaterial
  bumperPaint: MeshPhysicalMaterial
  glass: MeshStandardMaterial
  trim: MeshStandardMaterial
  alloy: MeshStandardMaterial
  headlamp: MeshStandardMaterial
  stopLight: MeshStandardMaterial
  dark: MeshStandardMaterial
  lining: MeshStandardMaterial
  body: Point[][]
  contours: Point[][]
  cabin: Point[][]
  sample: SampleFn
  roofStart: number
  roofEnd: number
  crown: (x: number, z: number) => number
  box: BoxFn
  line: LineFn
}

export function buildDetails(ctx: DetailsInput) {
  const {
    d,
    van,
    suv,
    half,
    width,
    axles,
    span,
    front,
    root,
    paint,
    bumperPaint,
    glass,
    trim,
    alloy,
    headlamp,
    stopLight,
    dark,
    lining,
    body,
    contours,
    cabin,
    sample,
    roofStart,
    roofEnd,
    crown,
    box,
    line,
  } = ctx

  const mid = (d.belt + d.clearance) / 2

  // Fascia profiles are drawn in the vehicle's XY plane, from the centre out.
  function panel(
    material: MeshStandardMaterial,
    z: number,
    base: number,
    outline: [number, number][],
    depth: number,
    bevel: number,
    side = 1,
    capDivisions?: number[],
  ) {
    const shape = new Shape()
    const upper: [number, number][] = []
    const lower: [number, number][] = []
    if (capDivisions) {
      // Sample matching columns along the upper and lower outline.
      const last = outline.length - 1
      for (const [span, divisions] of capDivisions.entries()) {
        for (let i = 0; i < divisions; i++) {
          const t = i / divisions
          const interpolate = ([ax, ay]: number[], [bx, by]: number[]): [number, number] =>
            [ax + (bx - ax) * t, ay + (by - ay) * t]
          upper.push(interpolate(outline[span], outline[span + 1]))
          lower.push(interpolate(outline[last - span], outline[last - 1 - span]))
        }
      }
      upper.push(outline[capDivisions.length])
      lower.push(outline[last - capDivisions.length])
      outline = [...upper, ...lower.slice().reverse()]
    }
    outline.forEach(([x, y], i) => {
      if (i === 0) shape.moveTo(side * x, y)
      else shape.lineTo(side * x, y)
    })
    shape.closePath()
    const extrusion = new ExtrudeGeometry(shape, {
      depth,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 1,
    })
    let geometry: BufferGeometry = extrusion
    if (capDivisions) {
      const wall = extrusion.groups[1]
      const positions: number[] = []
      const uv: number[] = []
      for (const [faceZ, reverse] of [[depth + bevel, false], [-bevel, true]] as const) {
        for (let i = 0; i < upper.length - 1; i++) {
          const a = lower[i]
          const b = lower[i + 1]
          const c = upper[i]
          const d = upper[i + 1]
          for (const [x, y] of reverse ? [a, c, b, b, c, d] : [a, b, c, b, d, c]) {
            positions.push(x, y, faceZ)
            uv.push(x, y)
          }
        }
      }
      for (let i = wall.start; i < wall.start + wall.count; i++) {
        const p = extrusion.attributes.position
        const tex = extrusion.attributes.uv
        positions.push(p.getX(i), p.getY(i), p.getZ(i))
        uv.push(tex.getX(i), tex.getY(i))
      }
      geometry = new BufferGeometry()
      geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
      geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
      geometry.computeVertexNormals()
      extrusion.dispose()
    }
    const mesh = new Mesh(geometry, material)
    mesh.position.set(0, base, z)
    root.add(mesh)
  }
  const grilleTop = van ? 0.58 : suv ? 0.61 : 0.405
  const grilleBase = van ? 0.55 : suv ? 0.525 : 0.52
  const grilleHeight = van ? 0.145 : suv ? 0.132 : 0.096
  const grilleY = mid - 0.055

  // Cut a through-opening in the nose and loft a tapered intake behind it.
  function aperture(inset: number) {
    const top = grilleTop - inset
    const base = grilleBase - inset
    const h = grilleHeight - inset
    return [
      new Vector2(-top + 0.022, grilleY + h),
      new Vector2(top - 0.022, grilleY + h),
      new Vector2(top, grilleY + h - 0.019),
      new Vector2(base, grilleY - h + 0.019),
      new Vector2(base - 0.022, grilleY - h),
      new Vector2(-base + 0.022, grilleY - h),
      new Vector2(-base, grilleY - h + 0.019),
      new Vector2(-top, grilleY + h - 0.019),
    ]
  }
  // Pair each section of the grille with its matching perimeter arc.
  // Close the sill with the same number of columns as the bonnet.
  const nose = contours[0]
  const shoulderEnd = noseShoulderEnd
  const columns = nose.length - 1 - 2 * shoulderEnd
  const perimeter = [...nose]
  for (let i = 1; i < columns; i++) {
    perimeter.push([
      nose.at(-1)![0] * (1 - (2 * i) / columns),
      nose[0][1],
      front,
    ])
  }
  const cornerDivisions = 2
  const rimShoulderEnd = 2 + sidePanelStrips + cornerDivisions
  const counts = [
    columns,
    cornerDivisions,
    sidePanelStrips,
    2,
    columns,
    2,
    sidePanelStrips,
    cornerDivisions,
  ]
  function opening(inset: number, depth: number) {
    const corners = aperture(inset)
    const rim: Point[] = []
    for (let i = 0; i < corners.length; i++) {
      const side = (i + 5) % corners.length
      for (let j = 0; j < counts[side]; j++) {
        const t = side === 0
          ? (nose[shoulderEnd + j][0] - nose[shoulderEnd][0]) /
            (nose[shoulderEnd + columns][0] - nose[shoulderEnd][0])
          : j / counts[side]
        const p = corners[side]
          .clone()
          .lerp(corners[(side + 1) % corners.length], t)
        rim.push([p.x, p.y, front + depth])
      }
    }
    return rim
  }
  const rim = opening(0, 0)
  const positions = [...rim.flat()]
  const inner: number[] = []
  const upperCorner: boolean[] = []
  let rimStart = 0
  for (let i = 0; i < counts.length; i++) {
    const side = (i + 5) % counts.length
    const corner = side === 1 || side === 7
    const innerCount = counts[side]
    const outerCount = corner ? shoulderEnd - sidePanelEnd : innerCount
    // The short grille bevel needs fewer samples than the body shoulder.
    // Share its vertices across adjacent outer faces instead of drawing a thin strip.
    for (let j = 0; j < outerCount; j++) {
      inner.push((rimStart + Math.round(j * innerCount / outerCount)) % rim.length)
      upperCorner.push(corner)
    }
    rimStart += innerCount
  }
  const middle: number[] = []
  for (const [i, [outerX, outerY]] of perimeter.entries()) {
    const [x, y] = rim[inner[i]]
    const next = (i + 1) % perimeter.length
    const prev = (i + perimeter.length - 1) % perimeter.length
    const [nextX, nextY] = rim[inner[next]]
    const [prevX, prevY] = rim[inner[prev]]
    const span = Math.hypot(nextX - prevX, nextY - prevY)
    middle.push(-1)
    if (upperCorner[i] || span < 0.052 || Math.hypot(outerX - x, outerY - y) < 0.16) continue
    middle[i] = positions.length / 3
    positions.push((x + outerX) / 2, (y + outerY) / 2, front)
  }
  const outerStart = positions.length / 3
  positions.push(...perimeter.flat())
  const indices: number[] = []
  for (let i = 0; i < perimeter.length; i++) {
    const j = (i + 1) % perimeter.length
    const a = outerStart + i
    const b = outerStart + j
    const c = inner[i]
    const d = inner[j]
    const m = middle[i]
    const n = middle[j]
    if (m >= 0 && n >= 0) {
      indices.push(c, m, d, d, m, n, m, a, n, n, a, b)
    } else if (m >= 0) {
      if (c !== d) indices.push(c, m, d)
      indices.push(d, m, b, m, a, b)
    } else if (n >= 0) {
      if (c !== d) indices.push(c, n, d)
      indices.push(c, a, n, n, a, b)
    } else {
      if (c !== d) indices.push(c, a, d)
      indices.push(d, a, b)
    }
  }
  const fasciaGeometry = new BufferGeometry()
  fasciaGeometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  fasciaGeometry.setIndex(indices)
  fasciaGeometry.computeVertexNormals()
  fasciaGeometry.addGroup(0, indices.length, 0)
  const fascia = new Mesh(fasciaGeometry, [bumperPaint])
  const fasciaPosition = fascia.geometry.getAttribute('position')
  const fasciaUv = new Float32Array(fasciaPosition.count * 2)
  for (let i = 0; i < fasciaPosition.count; i++) {
    fasciaUv[2 * i] = (fasciaPosition.getX(i) + width) / d.width
    fasciaUv[2 * i + 1] = (fasciaPosition.getY(i) - d.clearance) / 0.4
  }
  fascia.geometry.setAttribute('uv1', new Float32BufferAttribute(fasciaUv, 2))
  root.add(fascia)
  const throat = [
    [0, 0],
    [0.004, -0.005],
    [0.012, -0.005],
    [0.018, 0.005],
    [0.026, 0.071],
  ].map(([inset, depth]) => opening(inset, depth).reverse())
  const duct = skin(
    throat,
    [dark, trim],
    (row) => (row < 2 ? 1 : 0),
    true,
    (points, indices, start) => {
      // Close the intake behind the plate with horizontal strips. Keep
      // the rim indices at all four edges so the cap follows the same bend.
      const length = points.length - start
      const edge = (i: number) => start + length - 1 - (i % length)
      const rightEnd = 2 * rimShoulderEnd + columns
      let lower = Array.from({ length: columns + 1 }, (_, i) =>
        edge(length - i),
      )
      for (let row = 1; row <= rimShoulderEnd; row++) {
        const left = edge(row)
        const right = edge(rightEnd - row)
        const [x, y, z] = points[left]
        const upper = row === rimShoulderEnd
          ? Array.from({ length: columns + 1 }, (_, i) => edge(row + i))
          : [left, ...[0.25, 0.5, 0.75].map((t) =>
              points.push([x + (points[right][0] - x) * t, y, z]) - 1,
            ), right]
        let i = 0
        let j = 0
        while (i < lower.length - 1 || j < upper.length - 1) {
          const a = lower[i]
          const b = upper[j]
          const advanceUpper = j < upper.length - 1 &&
            (i === lower.length - 1 || points[upper[j + 1]][0] <= points[lower[i + 1]][0])
          if (advanceUpper) indices[0].push(a, b, upper[++j])
          else indices[0].push(a, b, lower[++i])
        }
        lower = upper
      }
    },
  )
  root.add(duct)
  for (let i = -10; i <= 10; i++) {
    const x = (i * (Math.min(grilleBase, grilleTop) - 0.047)) / 10
    box(
      root,
      trim,
      0.007,
      grilleHeight * 2 - 0.05,
      0.014,
      x,
      grilleY,
      front + 0.049,
    )
  }
  if (!suv) {
    for (let i = -2; i <= 2; i++) {
      const w = grilleBase + ((grilleTop - grilleBase) * (i + 3)) / 6
      box(
        root,
        trim,
        2 * w - 0.046,
        0.012,
        0.021,
        0,
        grilleY + (i * grilleHeight) / 3,
        front + 0.012,
      )
    }
  }
  for (const end of [-1, 1]) {
    const height = van ? 0.15 : suv ? 0.117 : 0.078
    panel(
      trim,
      end * half - 0.03,
      d.clearance,
      [
        [-0.755, height + 0.047],
        [-0.51, height],
        [0.51, height],
        [0.755, height + 0.047],
        [0.73, 0.033],
        [0.46, 0.008],
        [-0.46, 0.008],
        [-0.73, 0.033],
      ],
      0.06,
      0.009,
      1,
      [2, 8, 2],
    )

  }
  if (!van) {
    panel(
      trim,
      half - 0.008,
      mid,
      [
        [-0.34, 0.111],
        [0.34, 0.111],
        [0.275, -0.094],
        [-0.275, -0.094],
      ],
      0.016,
      0.008,
      1,
      [6],
    )
    box(root, alloy, 0.58, 0.015, 0.028, 0, mid + 0.099, half + 0.012)
    for (let i = -2; i <= 2; i++)
      box(
        root,
        dark,
        0.021,
        0.064,
        0.095,
        i * 0.15,
        d.clearance + 0.047,
        half + 0.012,
      )
  }
  box(root, alloy, 0.43, 0.105, 0.028, 0, mid, half + 0.005)
  if (van) {
    box(root, trim, 0.18, 0.044, 0.044, 0.16, d.belt - 0.24, half)

  } else box(root, paint, 1.42, 0.047, 0.21, 0, d.roof - 0.12, roofEnd + 0.163)

  // Follow the actual glass sections so seals and blades stay on the curved screens.
  function screenRow(
    row: number,
    rear: boolean,
    from = 0,
    to = 16,
    gap = 0.004,
  ) {
    const start = rear ? 27 : 0
    return cabin[row]
      .slice(start + from, start + to + 1)
      .map(([x, y, z]): Point => [x, y, z + (rear ? gap : -gap)])
  }
  for (const rear of van ? [false] : [false, true]) {
    const start = rear ? 27 : 0
    for (const row of [2, 12]) line(dark, 0.009, screenRow(row, rear))
    for (const column of [start, start + 16])
      line(
        dark,
        0.009,
        cabin.slice(2, 13).map((ring) => ring[column]),
      )
  }
  for (const from of [1, 8]) {
    const blade = screenRow(4, false, from, from + 6, 0.018)
    line(dark, 0.009, blade)
    const pivot = screenRow(2, false, from + 5, from + 5, 0.024)[0]
    line(trim, 0.008, [pivot, blade[3]])
  }
  if (!van) {
    line(dark, 0.011, screenRow(4, true, 3, 9, 0.017))
    line(trim, 0.012, [
      screenRow(2, true, 8, 8, 0.024)[0],
      screenRow(4, true, 6, 6, 0.026)[0],
    ])
    box(root, stopLight, 0.47, 0.016, 0.022, 0, d.roof - 0.119, roofEnd + 0.263)
  }
  const steel = new MeshStandardMaterial({
    color: 0x68717a,
    metalness: 0.48,
    roughness: 0.41,
  })

  const well = width - 0.127 - 0.302
  const undertray = new Mesh(underbody(contours, well, d.clearance), [lining])
  root.add(undertray)
  const pipeY = d.clearance + 0.031
  const mufflerZ = half - 0.315
  line(steel, 0.024, [
    [0, d.clearance + 0.058, axles[0] - 0.126],
    [0, pipeY, axles[0] + 0.15],
    [0, pipeY, 0],
    [0, pipeY, mufflerZ],
  ])
  box(root, steel, 0.625, 0.083, 0.194, 0, d.clearance + 0.037, mufflerZ)
  for (const side of [-1, 1]) {
    box(
      root,
      trim,
      0.027,
      0.092,
      0.201,
      side * 0.22,
      d.clearance + 0.037,
      mufflerZ,
    )
    box(root, trim, 0.062, 0.033, 2 * span, side * 0.36, d.clearance + 0.009, 0)
    for (const z of axles) {
      box(
        root,
        trim,
        well - 0.14,
        0.041,
        0.14,
        (side * (well + 0.14)) / 2,
        d.clearance + 0.014,
        z,
      )
      for (const dz of [-0.156, 0.156]) {
        box(
          root,
          steel,
          0.064,
          0.082,
          0.061,
          side * well,
          d.radius - 0.069,
          z + dz,
        )
      }
    }
  }
  const amber = new MeshStandardMaterial({
    color: 0xff9124,
    emissive: 0x8a4000,
  })
  const enamel = new MeshStandardMaterial({ color: 0x184684, roughness: 0.34 })
  const badge = van ? 'VAN' : suv ? 'SUV' : 'WGN'
  const registration = van ? 'VN4185' : suv ? 'SU7253' : 'WG6392'
  const plateWidth = 0.418
  const plateHeight = 0.094
  const plate = createPlateMaterial(registration, plateWidth, plateHeight)
  for (const end of [-1, 1]) {
    const y = end < 0 ? mid - 0.048 : mid
    const z = end < 0 ? front - 0.016 : half + 0.026
    box(root, dark, 2 * rearPlateHalfWidth, 0.11, 0.02, 0, y, z)
    const face = box(root, plate, plateWidth, plateHeight, 0.01, 0, y, z + end * 0.011)
    const plateUv = face.geometry.getAttribute('uv')
    const normals = face.geometry.getAttribute('normal')
    for (let i = 0; i < plateUv.count; i++) {
      // The blank corner of the texture covers the sides and back.
      if (normals.getZ(i) !== end) plateUv.setXY(i, 0, 0)
    }
    for (const side of [-1, 1]) {
      box(root, enamel, 0.027, 0.092, 0.003, side * 0.192, y, z + end * 0.017)
      if (end > 0)
        box(root, headlamp, 0.051, 0.012, 0.016, side * 0.147, y + 0.063, z)
    }
    for (const side of [-1, 1])
      box(root, steel, 0.018, 0.018, 0.009, side * 0.186, y, z + end * 0.017)
  }
  if (suv) {
    for (let i = -9; i <= 9; i++)
      box(
        root,
        steel,
        0.014,
        0.178,
        0.022,
        i * 0.056,
        mid - 0.055,
        front + 0.012,
      )
    for (const end of [-1, 1])
      box(
        root,
        steel,
        0.93,
        0.056,
        0.092,
        0,
        d.clearance + 0.056,
        end * (half + 0.002),
      )
  }
  if (van) {
    for (let i = -3; i <= 3; i++)
      line(
        paint,
        0.016,
        sample(
          18,
          (t) => roofStart + 0.18 + t * (roofEnd - roofStart - 0.36),
        ).map((z) => [i * 0.186, d.roof - crown(i * 0.186, z), z]),
      )
  }
  if (van) {
    line(steel, 0.023, [
      [0.252, pipeY, mufflerZ],
      [0.375, pipeY, half - 0.231],
      [0.434, d.clearance + 0.003, half - 0.121],
    ])
  }

  // Model-independent badging, fitted before the final body deformation.
  lettering(root, alloy, badge, mid + 0.143, half + 0.009, 0.007, 1)
  for (const end of [-1, 1]) {
    if (van && end === 1) continue
    const y = d.belt - (end < 0 ? 0.184 : 0.136)
    box(root, alloy, 0.092, 0.048, 0.022, 0, y, end * (half + 0.008))
    box(root, dark, 0.075, 0.032, 0.013, 0, y, end * (half + 0.016))
    for (const side of [-1, 1])
      box(
        root,
        alloy,
        0.032,
        0.007,
        0.005,
        side * 0.014,
        y,
        end * (half + 0.024),
      ).rotation.z = side * 0.46
  }
  const cowl = screenRow(2, false, 1, 15, 0.012)
  line(trim, 0.019, cowl)
  for (const side of [-1, 1]) {
    const washerZ = cabin[2][8][2] - 0.074
    box(root, dark, 0.047, 0.016, 0.032, side * 0.324, d.belt + 0.012, washerZ)
    if (van) {
      for (let i = 0; i < 4; i++) {
        const x = side * (0.105 + i * 0.096)
        box(root, dark, 0.067, 0.018, 0.032, x, d.belt + 0.008, washerZ - 0.113)
      }
    }
  }
  if (!van) {
    const antennaZ = roofEnd - 0.28
    const antennaY = d.roof - crown(0, antennaZ)
    box(root, trim, 0.067, 0.026, 0.158, 0, antennaY, antennaZ)
    box(
      root,
      paint,
      0.037,
      0.071,
      0.093,
      0,
      antennaY + 0.026,
      antennaZ,
    ).rotation.x = 0.55
    box(root, dark, 0.11, 0.038, 0.026, 0, mid + 0.081, half + 0.019)
    const camera = new Mesh(new SphereGeometry(0.014, 12, 8), enamel)
    camera.position.set(0, mid + 0.081, half + 0.029)
    root.add(camera)
  }
  if (suv) {
    for (const z of [roofStart + 0.45, roofEnd - 0.46]) {
      box(root, steel, 1.34, 0.032, 0.073, 0, d.roof + 0.056, z)
      for (const side of [-1, 1])
        box(
          root,
          trim,
          0.106,
          0.114,
          0.125,
          side * width * 0.63,
          d.roof + 0.018,
          z,
        )
    }
  }
  if (van)
    box(root, stopLight, 0.37, 0.026, 0.04, 0, d.roof - 0.186, half - 0.121)

  return {
    fascia,
    duct,
    undertray,
    steel,
    well,
    amber,
    enamel,
    plate,
    panel,
    mid,
    grilleY,
    pipeY,
    mufflerZ,
  }
}
