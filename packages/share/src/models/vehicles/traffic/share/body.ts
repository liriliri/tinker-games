import {
  BoxGeometry,
  CatmullRomCurve3,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  TubeGeometry,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { createInstance } from '../../../defineModel'
import { contourEnds } from './contour'
import { buildDetails } from './details'
import { trafficFinishes } from './finishes'
import { batch, rearPanel, sidePanelEnd, sidePanelStrips, skin } from './geometry'
import { glazing } from './glazing'
import { buildInterior } from './interior'
import { bodyMarkMap, bumperMarkMap, bumperMarks, rearDefoggerMap } from './markings'
import { buildSides } from './sides'
import {
  dimensions,
  type CarKind,
  type Point,
  type TrafficCarOptions,
} from './types'

export type { TrafficCarOptions } from './types'

export function buildTrafficCar(
  kind: CarKind,
  options: TrafficCarOptions = {},
) {
  const d = dimensions[kind]
  const van = kind === 'van'
  const half = d.length / 2
  const width = d.width / 2
  const axles = [-d.wheelbase / 2, d.wheelbase / 2]
  const root = new Group()
  const finishes = trafficFinishes()
  const paint = new MeshPhysicalMaterial({
    metalness: 0.45,
    roughness: 0.32,
    clearcoat: 0.72,
    clearcoatRoughness: 0.22,
    color: options.color ?? d.color,
  })
  const glass = new MeshStandardMaterial({
    color: 0x365569,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    metalness: 0.42,
    roughness: 0.2,
  })
  const trim = new MeshStandardMaterial({
    color: 0x20242a,
    ...finishes.plastic,
  })
  const alloy = new MeshStandardMaterial({
    color: 0xa6afb5,
    metalness: 0.67,
    roughness: 0.3,
  })
  const headlamp = new MeshStandardMaterial({
    color: 0xdcecf1,
    emissive: 0xb6e4ff,
    emissiveIntensity: 0.24,
    roughness: 0.3,
  })
  const taillamp = new MeshStandardMaterial({
    color: 0x981d29,
    emissive: 0xeb2433,
    emissiveIntensity: 0.21,
  })

  const stopLight = taillamp.clone()
  const runningLight = taillamp.clone()
  runningLight.emissiveIntensity = 0.16

  function box(
    parent: Group,
    material: MeshStandardMaterial,
    w: number,
    h: number,
    length: number,
    x: number,
    y: number,
    z: number,
    radius?: number,
  ) {
    const thickness = Math.min(w, h, length)
    // Use flat sections for thin trim and fasteners with millimetre-scale bevels.
    const geometry =
      radius === 0 || thickness < 0.022
        ? new BoxGeometry(w, h, length)
        : new RoundedBoxGeometry(
            w,
            h,
            length,
            thickness < 0.14 ? 1 : 2,
            radius ?? thickness * 0.4,
          )
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  function line(
    material: MeshStandardMaterial,
    radius: number,
    points: Point[],
  ) {
    const path = new CatmullRomCurve3(points.map((p) => new Vector3(...p)))
    // A straight strip needs only its end rings. Keep extra samples around tight bends.
    const segments =
      points.length === 2
        ? 1
        : points.length > 12
          ? points.length - 1
          : Math.max(4, points.length * 2)
    const sides = radius < 0.01 ? 5 : radius < 0.02 ? 6 : 8
    root.add(
      new Mesh(new TubeGeometry(path, segments, radius, sides), material),
    )
  }
  const suv = kind === 'suv'
  const arch = d.radius + (suv ? 0.065 : 0.045)
  const sample = (count: number, fn: (t: number) => number) =>
    Array.from({ length: count + 1 }, (_, i) => fn(i / count))
  const dashZ = d.windshield - 0.035
  const cabinRear = van ? 0.21 : 1.08
  const floor = d.clearance + 0.105

  const span = axles[1] - arch - 0.03
  const doors = [-span, 0.094, span]
  const handles = [-0.06, van ? 0.24 : span - 0.16]
  const landmarks = [
    dashZ - 0.1,
    cabinRear,
    ...doors,
    ...handles,
    -half,
    half,
    ...axles.flatMap((z) => [
      z - arch - 0.012,
      ...sample(20, (t) => z - arch * Math.cos(t * Math.PI)),
      z + arch + 0.012,
    ]),
  ]
  const regular = sample(68, (t) => half * (2 * t - 1)).filter((z) =>
    landmarks.every((point) => Math.abs(z - point) > 0.015),
  )
  const stations = [...landmarks, ...regular].sort((a, b) => a - b)

  // Evaluate the door pressing in vehicle space, independent of the arch cutout.
  const shoulderY = d.belt - 0.135
  function outerX(y: number, z: number) {
    const t = Math.min(
      1,
      Math.max(0, (y - d.clearance) / (shoulderY - d.clearance)),
    )
    const distance =
      Math.hypot(Math.abs(z) - axles[1], Math.max(0, y - d.radius)) - arch
    const flare = Math.exp(-((distance / 0.105) ** 2))
    const waist =
      (van ? 0.007 : suv ? 0.016 : 0.022) * Math.sin(Math.PI * t) ** 2
    const returnDepth = 0.026 * (1 - t) ** 3
    const fade = Math.min(1, Math.max(0, (half - Math.abs(z) - 0.34) / 0.16))
    const taper = Math.max(0, 1 - (half - Math.abs(z)) / 0.34)
    return (
      width -
      0.14 * taper ** 3 -
      returnDepth +
      fade * ((suv ? 0.027 : 0.014) * flare - waist * (1 - flare))
    )
  }
  const body = stations.map((z) => {
    const dist = Math.abs(Math.abs(z) - axles[1])
    const sill =
      dist > arch + 1e-6
        ? d.clearance
        : d.radius + Math.sqrt(Math.max(0, arch ** 2 - dist ** 2))
    const taper = Math.max(0, 1 - (half - Math.abs(z)) / 0.34)
    const w = width - 0.14 * taper ** 3
    const top = d.belt - (z < 0 ? 0.095 : 0.035) * taper ** 2

    const lower = sill + 0.012

    const hoodLength = half + d.windshield - (van ? 0.61 : 0.85)
    const hood =
      Math.sin(Math.PI * Math.min(1, Math.max(0, (z + half) / hoodLength))) ** 2
    const edge: Point[] = [
      [w - 0.09, sill, z],
      [outerX(lower, z) - 0.01, sill + 0.003, z],
      [outerX(lower, z), lower, z],
      [outerX((lower + top - 0.135) / 2, z), (lower + top - 0.135) / 2, z],
      [outerX(top - 0.135, z), top - 0.135, z],
      [w - 0.004, top - 0.081, z],
      [w - 0.016, top - 0.044, z],
      [w - 0.05, top - 0.019, z],
      [w - 0.12, top - 0.006, z],
      [w * 0.62, top + hood * 0.022, z],
    ]
    return [
      ...edge.map(([x, y, z]): Point => [-x, y, z]),
      [0, top + 0.008, z] as Point,
      ...edge.reverse(),
    ]
  })
  // Keep the sill edges sharp while rounding the shoulder and bonnet creases.
  const contours = body.map((ring) => {
    const shoulder = new CatmullRomCurve3(
      ring.slice(4, 17).map((point) => new Vector3(...point)),
    )

    // Keep the shoulder landmarks, with narrower strips across the bonnet.
    const steps = [4, 3, 3, 2, 5, 7]
    const spans = [...steps, ...steps.slice().reverse()]
    const crown = [shoulder.getPoint(0)]
    spans.forEach((count, span) => {
      for (let i = 1; i <= count; i++)
        crown.push(shoulder.getPoint((span + i / count) / spans.length))
    })
    const lower = ring[2][1]
    const upper = ring[4][1]
    const z = ring[0][2]
    const panel = sample(sidePanelStrips, (t) => lower + (upper - lower) * t).slice(0, -1)
    return [
      ...ring.slice(0, 2),
      ...panel.map((y): Point => [-outerX(y, z), y, z]),
      ...crown.map((p): Point => [p.x, p.y, p.z]),
      ...panel.reverse().map((y): Point => [outerX(y, z), y, z]),
      ...ring.slice(-2),
    ]
  })
  // Keep the arch, trim and aperture landmarks, and the sections feeding
  // the bumper bend. Merge the straighter runs between those sections.
  const required = new Set(landmarks)
  function canSpan(start: number, end: number) {
    const z0 = stations[start]
    const length = stations[end] - z0
    for (let row = start + 1; row < end; row++) {
      const z = stations[row]
      if (required.has(z) || Math.abs(z) >= half - 0.46) return false
      const t = (z - z0) / length
      for (const [column, [x, y]] of contours[row].entries()) {
        const [ax, ay] = contours[start][column]
        const [bx, by] = contours[end][column]
        if (
          Math.hypot(x - (ax + (bx - ax) * t), y - (ay + (by - ay) * t)) >
          0.0005
        )
          return false
      }
    }
    return true
  }
  const shellRows = [0]
  for (let start = 0; start < stations.length - 1; ) {
    let end = start + 1
    while (end + 1 < stations.length && canSpan(start, end + 1)) end++
    shellRows.push(end)
    start = end
  }
  const shellContours = shellRows.map((row) => contours[row])

  const centreColumn = (contours[0].length - 1) / 2
  // Both sides share the same side-profile paint map. Other body parts
  // use the base paint and the shell's trim keeps its original grain UVs.
  const marks = doors.flatMap((z) => {
    const edge = contours[stations.indexOf(z)]
      .slice(2, sidePanelEnd + 13)
      .filter(([, y]) => y > d.clearance + 0.06)
    if (edge.length < 2) return []
    return [{
      points: [[z, edge[0][1]], [z, edge.at(-1)![1]]] as [number, number][],
      radius: 0.0025,
    }]
  })
  if (van) {
    marks.push({
      points: sample(32, (t): [number, number] => [
        (span - 0.03) * (2 * t - 1),
        d.clearance + 0.129 + 0.024 * (1 - 2 * t) ** 2 + 0.054 * t ** 3,
      ]),
      radius: 0.008,
    })
  }
  const markHeight = d.belt + 0.04 - d.clearance
  const shellPaint = paint.clone()
  shellPaint.map = bodyMarkMap(kind, d.length, d.clearance, markHeight, marks)
  shellPaint.userData.finish = 0
  const bumperHeight = van ? 0.15 : suv ? 0.117 : 0.078
  const bumperPaint = paint.clone()
  bumperPaint.map = bumperMarkMap(d.width, d.clearance, bumperHeight)
  bumperPaint.userData.finish = 0
  const hoodEnd = d.windshield - (van ? 0.61 : 0.85) * 0.93 + 0.05
  const hoodMarks = [-1, 1].map((side) => ({
    points: body.filter((ring) => ring[11][2] < hoodEnd)
      .map((ring): [number, number] => [ring[11][2], side * ring[11][0]]),
    radius: 0.0035,
  }))
  const hoodPaint = paint.clone()
  hoodPaint.map = bodyMarkMap(`hood:${kind}`, d.length, -width, d.width, hoodMarks, 2048, 512)
  hoodPaint.map.channel = 2
  hoodPaint.userData.finish = 0

  const tailMarks = bumperMarks(d.clearance, bumperHeight)
  if (van) {
    const mid = (d.belt + d.clearance) / 2 + 0.016
    const lowerSeam = (d.belt - d.clearance - 0.22) / 2
    tailMarks.push(
      { points: [[0, mid - lowerSeam], [0, mid + lowerSeam]], radius: 0.005 },
      { points: [[0, d.belt - 0.04], [0, d.roof - 0.06]], radius: 0.005 },
    )
  } else {
    for (const side of [-1, 1]) {
      tailMarks.push({
        points: [
          [side * 0.66, d.belt - 0.216],
          [side * 0.635, (d.belt + d.clearance) / 2 - 0.018],
          [side * 0.53, d.clearance + 0.21],
          [0, d.clearance + 0.197],
        ],
        radius: 0.004,
      })
    }
  }
  const tailHeight = d.roof + 0.04 - d.clearance
  const tailPaint = paint.clone()
  tailPaint.map = bodyMarkMap(`tail:${kind}`, d.width, d.clearance, tailHeight, tailMarks, 1024, 512)
  tailPaint.userData.finish = 0
  const shell = skin(
    shellContours,
    [shellPaint, trim, tailPaint, hoodPaint],
    (row, i) => {
      const z = stations[shellRows[row]]
      if (i === contours[0].length - 1) return undefined
      if (
        z >= dashZ - 0.1 &&
        z < cabinRear &&
        i >= centreColumn - 14 &&
        i < centreColumn + 14
      )
        return undefined
      if (i <= 1 || i >= contours[0].length - 3) return 1
      if (z < hoodEnd && i >= centreColumn - 14 && i < centreColumn + 14)
        return 3
      return 0
    },
    true,
    rearPanel,
  )
  const shellPosition = shell.geometry.getAttribute('position')
  const markUv = new Float32Array(shellPosition.count * 2)
  const hoodUv = new Float32Array(markUv.length)
  for (let i = 0; i < shellPosition.count; i++) {
    const cap = i >= shellContours.length * shellContours[0].length
    markUv[2 * i] = cap
      ? (shellPosition.getX(i) + width) / d.width
      : (shellPosition.getZ(i) + half) / d.length
    markUv[2 * i + 1] = (shellPosition.getY(i) - d.clearance) /
      (cap ? tailHeight : markHeight)
    hoodUv[2 * i] = (shellPosition.getZ(i) + half) / d.length
    hoodUv[2 * i + 1] = (shellPosition.getX(i) + width) / d.width
  }
  shell.geometry.setAttribute('uv1', new Float32BufferAttribute(markUv, 2))
  shell.geometry.setAttribute('uv2', new Float32BufferAttribute(hoodUv, 2))
  const sideNormals = shell.geometry.getAttribute('normal')
  shellContours.forEach((ring, row) => {
    const z = stations[shellRows[row]]
    if (Math.abs(z) > half - 0.35) return
    const step = 0.001
    for (let i = 2; i <= sidePanelEnd; i++) {
      const y = ring[i][1]
      const dy = (outerX(y + step, z) - outerX(y - step, z)) / (2 * step)
      const dz = (outerX(y, z + step) - outerX(y, z - step)) / (2 * step)
      const length = Math.hypot(1, dy, dz)
      for (const side of [-1, 1]) {
        const column = side < 0 ? i : ring.length - 1 - i
        sideNormals.setXYZ(
          row * ring.length + column,
          side / length,
          -dy / length,
          -dz / length,
        )
      }
    }
  })
  // At a landmark the trim can use the exact section vertices, including the shoulder.
  function surfaceX(z: number, y: number) {
    const section = contours[stations.indexOf(z)]
    for (let i = 2; i <= centreColumn; i++) {
      const [x0, y0] = section[i - 1]
      const [x1, y1] = section[i]
      if (y <= y1) return -(x0 + ((x1 - x0) * (y - y0)) / (y1 - y0))
    }
    return width - 0.12
  }
  root.add(shell)

  // Horizontal contours wrap both screens and round the roof shoulders.
  const levels = [
    0, 0.035, 0.07, 0.09, 0.12, 0.2, 0.35, 0.5, 0.65, 0.78, 0.84, 0.87, 0.9,
    0.94, 0.97, 0.99, 1,
  ]
  const roofStart = d.windshield + 0.21
  const roofEnd = half - 0.274 - (van ? 0.04 : suv ? 0.49 : 0.34)
  const roofCentre = (roofStart + roofEnd) / 2
  function crown(x: number, z: number) {
    const along = (z - roofCentre) / ((roofEnd - roofStart) / 2)
    return (
      (van ? 0.012 : 0.035) * (x / (width - 0.24)) ** 2 +
      (van ? 0.012 : suv ? 0.036 : 0.048) * along ** 2
    )
  }
  const cabin = levels.map((t) => {
    const roll = Math.max(0, (t - 0.85) / 0.15) ** 2
    const w = width - 0.065 - (van ? 0.045 : 0.155) * t ** 1.55 - 0.105 * roll
    const y = d.belt - 0.028 + (d.roof - d.belt + 0.028) * t
    const nose = d.windshield - (van ? 0.61 : 0.85) * (1 - t) + 0.21 * roll
    const tail =
      half - 0.094 - (van ? 0.04 : suv ? 0.49 : 0.34) * t ** 1.6 - 0.18 * roll
    const screen = sample(16, (u) => u * 2 - 1).map((u): Point => [
      u * (w - 0.09),
      y,
      nose + 0.09 * u * u,
    ])
    const rear = sample(16, (u) => 1 - u * 2).map((u): Point => [
      u * (w - 0.09),
      y,
      tail - 0.055 * u * u,
    ])
    const flank: Point[] = [
      [w - 0.03, y, nose + 0.127],
      [w, y, nose + 0.2],
      [w, y, nose + 0.235],
      [w, y, 0.04],
      [w, y, 0.145],
      [w, y, 1.05 - t * 0.09],
      [w, y, 1.115 - t * 0.09],
      [w, y, tail - 0.29 - t * 0.075],
      [w, y, tail - 0.19],
      [w - 0.03, y, tail - 0.095],
    ]
    const ring: Point[] = [
      ...screen,
      ...flank,
      ...rear,
      ...flank.reverse().map(([x, y, z]): Point => [-x, y, z]),
    ]
    for (const point of ring) point[1] -= crown(point[0], point[2]) * t ** 4
    return ring
  })

  // Lay the roof out as transverse rows, using the windscreen and rear
  // screen edges directly. Only the two shoulder strips change resolution.
  const steps = van ? 4 : 3
  const rowCount = 11 * steps
  // Use the existing pillar-aligned rows and retain the wagon's glass edges.
  const roofRows = sample(11, (t) => Math.round(t * rowCount))
  if (kind === 'wagon') roofRows.splice(2, 0, 4)
  const shoulderStart = levels.indexOf(0.9)
  function roofPoint(level: number, column: number, row: number): Point {
    const u = column / 8 - 1
    const v = row / rowCount
    const front = cabin[level][column]
    const rear = cabin[level][43 - column]
    const x = front[0] + u * 0.09 * 4 * v * (1 - v)
    const z = front[2] + (rear[2] - front[2]) * v
    const t = levels[level]
    const y =
      d.belt - 0.028 + (d.roof - d.belt + 0.028) * t - crown(x, z) * t ** 4
    return [x, y, z]
  }
  for (let level = shoulderStart + 1; level < levels.length; level++) {
    for (let k = 1; k < 11; k++) {
      cabin[level][16 + k] = roofPoint(level, 16, k * steps)
      cabin[level][54 - k] = roofPoint(level, 0, k * steps)
    }
  }
  const innerPoint = ([x, y, z]: Point): Point => [
    x * 0.994,
    y - 0.004,
    z * 0.996,
  ]
  function roofGrid(inside: boolean) {
    return (points: Point[], indices: number[][], start: number) => {
      const last = levels.length - 1
      const stride = cabin[0].length
      function vertex(level: number, col: number, row: number) {
        const base = start - (last - level) * stride
        if (row === 0) return base + col
        if (row === rowCount) return base + 43 - col
        if ((col === 0 || col === 16) && row % steps === 0) {
          const k = row / steps
          return base + (col === 0 ? stride - k : 16 + k)
        }
        const point = roofPoint(level, col, row)
        return points.push(inside ? innerPoint(point) : point) - 1
      }
      const grid = roofRows.map((row) =>
        Array.from({ length: 17 }, (_, col) => vertex(last, col, row)),
      )
      for (let row = 0; row < grid.length - 1; row++) {
        for (let col = 0; col < 16; col++) {
          const a = grid[row][col],
            b = grid[row + 1][col]
          const window =
            kind === 'wagon' &&
            roofRows[row] >= 4 &&
            roofRows[row] < 21 &&
            col >= 2 &&
            col < 14
          if (window && inside) continue
          const target = indices[window ? 2 : 0]
          const c = grid[row][col + 1],
            d = grid[row + 1][col + 1]
          target.push(a, b, c, c, b, d)
        }
      }
      // Pair the shoulder strips by pillar station. Only the wagon's
      // extra glass-edge sample needs a three-triangle transition.
      for (const col of [0, 16]) {
        const stations = col === 0 ? [...roofRows].reverse() : roofRows
        let lower = stations.map((row) =>
          row % steps === 0 ? vertex(shoulderStart, col, row) : undefined,
        )
        for (let level = shoulderStart + 1; level <= last; level++) {
          const upper = stations.map((row, i) =>
            level === last
              ? grid[col === 0 ? grid.length - 1 - i : i][col]
              : vertex(level, col, row),
          )
          for (let i = 0; i < upper.length - 1; i++) {
            const a = lower[i]
            if (a === undefined) continue
            const b = upper[i]
            const c = upper[i + 1]
            const d = lower[i + 1]
            if (d === undefined) {
              const end = lower[i + 2]!
              indices[0].push(a, b, c, a, c, end, end, c, upper[i + 2])
            } else {
              indices[0].push(a, b, c, a, c, d)
            }
          }
          lower = upper
        }
      }
    }
  }
  function cabinFinish(row: number, i: number) {
    if (row >= shoulderStart && i % 27 >= 16) return undefined
    if (row < 2 || row > 11) return 0
    const face = i % 27

    if (face < 16) return van && i >= 27 ? 0 : row === 2 || row === 11 ? 2 : 1
    const panel = i < 27 ? i : 69 - i
    if (panel < 18 || panel > (van ? 19 : 23)) return 0
    return row === 2 ||
      row === 11 ||
      panel === 18 ||
      panel === 20 ||
      panel === 22
      ? 2
      : 1
  }
  const cabinMaterials = [paint, trim]
  if (kind === 'wagon') {
    const roofGlass = new MeshPhysicalMaterial({
      color: 0x142936,
      roughness: 0.16,
      metalness: 0.46,
      clearcoat: 1,
      side: DoubleSide,
    })
    roofGlass.userData.finish = 1
    cabinMaterials.push(roofGlass)
  }
  if (van) cabinMaterials.push(tailPaint)
  const canopy = skin(
    cabin,
    cabinMaterials,
    (row, i) => {
      const finish = cabinFinish(row, i)
      if (finish === undefined || finish === 1) return undefined
      if (finish === 2) return 1
      return van && i >= 27 && i < 43 ? 2 : 0
    },
    true,
    roofGrid(false),
  )
  if (van) {
    const position = canopy.geometry.getAttribute('position')
    const uv = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i++) {
      uv[2 * i] = (position.getX(i) + width) / d.width
      uv[2 * i + 1] = (position.getY(i) - d.clearance) / tailHeight
    }
    canopy.geometry.setAttribute('uv1', new Float32BufferAttribute(uv, 2))
  }
  root.add(canopy)

  const front = -half
  const { headliner, dark, upholstery, lining, display, steeringWheel } =
    buildInterior({
      d,
      van,
      suv,
      half,
      width,
      span,
      dashZ,
      cabinRear,
      floor,
      root,
      finishes,
      trim,
      alloy,
      headlamp,
      taillamp,
      cabin,
      innerPoint,
      cabinFinish,
      roofGrid,
      box,
      line,
    })

  const {
    fascia,
    duct,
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
  } = buildDetails({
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
    })

  const chassis = new Group()
  const sprungBody = new Group()
  sprungBody.name = 'sprungBody'
  sprungBody.position.y = d.belt * 0.6
  root.position.y = -sprungBody.position.y
  sprungBody.add(root)
  chassis.add(sprungBody)
  const anchors: Record<string, Group> = { steeringWheel, sprungBody }
  const wheels: Group[] = []

  buildSides({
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
    finishes,
    paint,
    trim,
    alloy,
    headlamp,
    taillamp,
    stopLight,
    runningLight,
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
  })

  // STR1 surface slots are independent of the preview material colours.
  for (const [finish, material] of [
    paint,
    glass,
    trim,
    dark,
    alloy,
    null,
    finishes.tyre,
    taillamp,
    stopLight,
    runningLight,
    headlamp,
    plate,
    enamel,
    amber,
    upholstery,
    lining,
    null,
    steel,
    display,
  ].entries()) {
    if (material) material.userData.finish = finish
  }
  batch(root)
  const offset = contourEnds(root, d, [canopy, headliner, shell, fascia, duct])
  // Offset the inner pane only after the final curvature is known.
  const apertures = cabin.map((ring) =>
    ring.map(([x, y, z]): Point => [x, y, z + offset(x, y, z)]),
  )
  const glazingMaterials = [glass, dark]
  if (!van) {
    const rearGlass = glass.clone()
    rearGlass.map = rearDefoggerMap()
    glazingMaterials.push(rearGlass)
  }
  root.add(new Mesh(glazing(apertures, van), glazingMaterials))
  chassis.traverse((node) => {
    if (node instanceof Mesh) {
      node.castShadow = true
      node.receiveShadow = true
    }
  })
  const instance = createInstance(chassis, {
    origin: 'native',
    anchors,
    owned: (mesh) => [mesh.geometry, mesh.material],
  })

  const trackRadius = width - 0.127
  // Limit the inner tyre to the tested steering envelope.
  const maxCurvature = 1 / (d.wheelbase / Math.tan(0.494) + trackRadius)
  let curvature = 0
  return {
    ...instance,
    tail: half,
    /** Centre steering angle in radians, positive to the left (-X). */
    setSteering(angle: number) {
      if (!Number.isFinite(angle))
        throw new RangeError('Invalid steering angle')
      const limit = Math.atan(d.wheelbase * maxCurvature)
      const steer = Math.max(-limit, Math.min(limit, angle))
      curvature = Math.tan(steer) / d.wheelbase
      for (const joint of [
        anchors.frontLeftKnuckle,
        anchors.frontRightKnuckle,
      ]) {
        joint.rotation.y = Math.atan2(
          d.wheelbase * curvature,
          1 + joint.position.x * curvature,
        )
      }
      steeringWheel.rotation.z = steer * 14
    },
    /** Incremental travel at the rear axle centre in metres, positive forward (-Z). */
    roll(distance: number) {
      if (!Number.isFinite(distance))
        throw new RangeError('Invalid travel distance')
      for (const wheel of wheels) {
        const joint = wheel.parent!
        const scale = Math.hypot(
          1 + joint.position.x * curvature,
          (axles[1] - joint.position.z) * curvature,
        )
        wheel.rotation.x =
          (wheel.rotation.x - (distance * scale) / d.radius) % (Math.PI * 2)
      }
    },
  }
}
