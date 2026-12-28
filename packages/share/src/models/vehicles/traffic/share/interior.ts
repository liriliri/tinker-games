import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  TorusGeometry,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { batch, skin } from './geometry'
import { createGaugeMaterial, type TrafficMaterials } from './materials/createMaterials'
import type { BoxFn, Dimensions, EndCapFn, LineFn, Point } from './types'

export interface InteriorInput {
  d: Dimensions
  van: boolean
  suv: boolean
  half: number
  width: number
  span: number
  dashZ: number
  cabinRear: number
  floor: number
  root: Group
  materials: Pick<TrafficMaterials, 'upholstery'>
  trim: MeshStandardMaterial
  alloy: MeshStandardMaterial
  headlamp: MeshStandardMaterial
  taillamp: MeshStandardMaterial
  cabin: Point[][]
  innerPoint: (point: Point) => Point
  cabinFinish: (row: number, i: number) => number | undefined
  roofGrid: (inside: boolean) => EndCapFn
  box: BoxFn
  line: LineFn
}

export function buildInterior(ctx: InteriorInput) {
  const {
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
    materials,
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
  } = ctx

  const front = -half
  const dark = new MeshStandardMaterial({ color: 0x101419, roughness: 0.52 })

  const upholstery = new MeshStandardMaterial({
    color: van ? 0x515961 : suv ? 0x744a34 : 0x626066,
    roughness: 1,
    ...materials.upholstery,
  })
  const lining = trim.clone()
  lining.side = DoubleSide
  const inner = cabin.map((ring) => ring.map(innerPoint))
  const headliner = skin(
    inner,
    [lining],
    (row, i) => {
      const finish = cabinFinish(row, i)
      return finish === undefined || finish === 1 ? undefined : 0
    },
    true,
    roofGrid(true),
  )
  root.add(headliner)
  function screenShelf() {
    const edge = cabin[2].slice(0, 17)
    const vertices = edge.flat()
    const indices: number[] = []
    const rear = edge.length
    // Match every sample at the windscreen; the straight dash edge only
    // needs one vertex per pair. Adjacent strips share indices and normals.
    for (let i = 0; i < edge.length; i += 2) {
      vertices.push(edge[i][0], d.belt + 0.053, dashZ)
    }
    for (let i = 0; i < edge.length - 1; i += 2) {
      const left = rear + i / 2
      const right = left + 1
      indices.push(i, left, i + 1, i + 1, left, right, i + 1, right, i + 2)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    geometry.addGroup(0, indices.length, 0)
    return new Mesh(geometry, [lining])
  }
  root.add(screenShelf())
  const seatZ = van ? -0.46 : -0.24
  const seatX = width * 0.45

  const seatBase = d.belt - (van ? 0.36 : 0.315)
  const seatTop = d.belt + (d.roof - d.belt) * 0.48
  const seatHeight = seatTop - seatBase
  const footwellStart = Math.max(-span, dashZ - 0.1)
  // Passenger floors extend below the rear bench to the cabin bulkhead.
  const footwellEnd = van ? Math.min(span, cabinRear) : cabinRear
  const cabinLength = footwellEnd - footwellStart
  const centreZ = (footwellStart + footwellEnd) / 2
  const wallHeight = d.belt - floor
  const wallY = floor + wallHeight / 2
  const cabinWidth = width - 0.12
  // Fit the flat floor and footwell liner with straight panel edges.
  box(root, dark, cabinWidth * 2, 0.063, cabinLength, 0, floor, centreZ, 0)
  // Narrow the footwell between the front wheel houses.
  const toeWidth = 2 * (width - 0.435)
  box(root, trim, toeWidth, wallHeight + 0.02, 0.079, 0, wallY, dashZ - 0.08, 0)
  if (footwellStart > dashZ - 0.1)
    box(
      root,
      dark,
      toeWidth,
      0.063,
      footwellStart - dashZ + 0.1,
      0,
      floor,
      (footwellStart + dashZ - 0.1) / 2,
      0,
    )
  for (const side of [-1, 1]) {
    const gap = cabinWidth - toeWidth / 2
    box(
      root,
      trim,
      gap,
      wallHeight,
      0.049,
      side * (cabinWidth - gap / 2),
      wallY,
      footwellStart + 0.025,
      0,
    )
  }
  box(
    root,
    trim,
    cabinWidth * 2,
    wallHeight,
    0.06,
    0,
    wallY,
    footwellEnd - 0.03,
    0,
  )
  for (const side of [-1, 1]) {
    box(
      root,
      trim,
      0.111,
      wallHeight,
      cabinLength,
      side * cabinWidth,
      wallY,
      centreZ,
      0,
    )
    box(
      root,
      upholstery,
      0.078,
      0.18,
      0.76,
      side * (cabinWidth - 0.055),
      d.belt - 0.143,
      seatZ - 0.2,
    )
    box(
      root,
      trim,
      0.13,
      0.064,
      0.48,
      side * (cabinWidth - 0.092),
      seatBase + 0.123,
      seatZ - 0.21,
    )
    box(
      root,
      alloy,
      0.021,
      0.024,
      0.129,
      side * (cabinWidth - 0.097),
      d.belt - 0.104,
      seatZ - 0.435,
    )
  }
  box(
    root,
    trim,
    0.235,
    seatBase - floor + 0.11,
    seatZ - dashZ + 0.23,
    0,
    (seatBase + floor + 0.11) / 2,
    (seatZ + dashZ) / 2,
  )
  box(root, upholstery, 0.205, 0.076, 0.314, 0, seatBase + 0.127, seatZ - 0.065)
  box(root, alloy, 0.106, 0.021, 0.184, 0, seatBase + 0.116, seatZ - 0.385)
  box(root, dark, 0.066, 0.089, 0.082, 0, seatBase + 0.165, seatZ - 0.385)
  box(root, trim, 0.28, 0.294, 0.132, 0, d.belt - 0.091, dashZ + 0.105)
  box(root, trim, 1.43, 0.245, 0.266, 0, d.belt - 0.074, dashZ + 0.025)
  box(
    root,
    trim,
    2 * (width - 0.16),
    0.105,
    0.49,
    0,
    d.belt + 0.064,
    dashZ - 0.09,
  )
  box(root, alloy, 1.31, 0.015, 0.02, 0, d.belt + 0.073, dashZ + 0.154)
  box(
    root,
    dark,
    0.255,
    0.154,
    0.036,
    0,
    d.belt + 0.153,
    dashZ + 0.128,
  ).rotation.x = -0.15
  box(root, trim, 0.32, 0.101, 0.19, -seatX, d.belt + 0.117, dashZ + 0.04)
  const display = new MeshStandardMaterial({
    color: 0x081626,
    emissive: 0x103652,
    emissiveIntensity: 0.6,
  })
  box(
    root,
    display,
    0.231,
    0.126,
    0.008,
    0,
    d.belt + 0.156,
    dashZ + 0.148,
  ).rotation.x = -0.15
  const steeringColumn = new Group()
  steeringColumn.position.set(-seatX, d.belt + 0.126, dashZ + 0.265)
  steeringColumn.rotation.x = -0.42
  const steeringWheel = new Group()
  steeringWheel.name = 'steeringWheel'
  steeringColumn.add(steeringWheel)
  root.add(steeringColumn)
  const gauges: MeshStandardMaterial[] = []
  for (const side of [-1, 1]) {
    const gaugeX = -seatX + side * 0.06
    const gaugeY = d.belt + 0.128
    const gaugeZ = dashZ + 0.169
    const bezel = new Mesh(new TorusGeometry(0.036, 0.0025, 4, 20), alloy)
    bezel.position.set(gaugeX, gaugeY, gaugeZ)
    root.add(bezel)

    const dial = createGaugeMaterial(side)
    gauges.push(dial)
    const geometry = new CylinderGeometry(0.036, 0.036, 0.036, 32)
    const { position, normal, uv } = geometry.attributes
    for (let i = 0; i < position.count; i++) {
      if (normal.getY(i) > 0.5)
        uv.setXY(i, 0.5 + position.getX(i) / 0.072, 0.5 - position.getZ(i) / 0.072)
    }
    // The positive-Y cap becomes the driver-facing dial after rotation.
    const housing = new Mesh(geometry, [dark, dial, dark])
    housing.rotation.x = Math.PI / 2
    housing.position.set(gaugeX, gaugeY, gaugeZ - 0.018)
    root.add(housing)

    const knob = new Mesh(new CylinderGeometry(0.024, 0.026, 0.024, 24), alloy)
    knob.rotation.x = Math.PI / 2
    knob.position.set(side * 0.087, d.belt - 0.046, dashZ + 0.18)
    root.add(knob)
    box(
      root,
      headlamp,
      0.003,
      0.009,
      0.003,
      side * 0.087,
      d.belt - 0.031,
      dashZ + 0.193,
    )
    for (let key = -1; key <= 1; key++) {
      box(
        steeringWheel,
        trim,
        0.016,
        0.019,
        0.01,
        side * 0.094 + key * 0.022,
        0,
        0.014,
      )
      box(
        steeringWheel,
        alloy,
        0.008,
        0.002,
        0.002,
        side * 0.094 + key * 0.022,
        0,
        0.02,
      )
    }
    const pedalX = -seatX + side * 0.087
    const pedalY = floor + 0.132
    const pedalW = side < 0 ? 0.102 : 0.055
    box(
      root,
      alloy,
      0.022,
      0.172,
      0.018,
      pedalX,
      pedalY + 0.071,
      dashZ + 0.011,
    ).rotation.x = -0.45
    box(
      root,
      dark,
      pedalW,
      0.105,
      0.023,
      pedalX,
      pedalY,
      dashZ + 0.049,
    ).rotation.x = -0.32
    for (let groove = -2; groove <= 2; groove++) {
      box(
        root,
        trim,
        pedalW - 0.009,
        0.005,
        0.005,
        pedalX,
        pedalY + groove * 0.017,
        dashZ + 0.061 - groove * 0.0056,
      )
    }
    for (let slat = 0; slat < 3; slat++)
      box(
        root,
        dark,
        0.124,
        0.009,
        0.017,
        side * 0.564,
        d.belt + 0.095 + slat * 0.012,
        dashZ + 0.154,
      )
  }
  const steering = new Mesh(new TorusGeometry(0.158, 0.017, 6, 32), dark)
  steeringWheel.add(steering)
  box(steeringWheel, trim, 0.115, 0.085, 0.096, 0, 0, -0.015)
  box(steeringWheel, dark, 0.3, 0.028, 0.024, 0, 0, 0)
  box(steeringWheel, alloy, 0.025, 0.138, 0.023, 0, -0.085, 0)
  batch(steeringWheel)
  box(root, trim, 0.217, 0.069, 0.052, 0, d.roof - 0.136, d.windshield + 0.075)
  box(root, dark, 0.024, 0.073, 0.029, 0, d.roof - 0.101, d.windshield + 0.075)
  if (van)
    box(
      root,
      trim,
      1.61,
      d.roof - d.belt - 0.04,
      0.046,
      0,
      (d.roof + d.belt) / 2,
      0.19,
    )
  else {
    box(
      root,
      trim,
      1.397,
      seatHeight * 0.87,
      0.165,
      0,
      seatBase + seatHeight * 0.435,
      1.004,
    )
    box(
      root,
      dark,
      1.24,
      seatBase - floor - 0.064,
      0.355,
      0,
      (seatBase + floor - 0.064) / 2,
      0.762,
    )
    for (const side of [-1, 1]) {
      box(
        root,
        upholstery,
        0.478,
        seatHeight * 0.78,
        0.102,
        side * seatX,
        seatBase + seatHeight * 0.401,
        0.916,
      ).rotation.x = 0.092
      box(
        root,
        dark,
        0.043,
        seatHeight * 0.728,
        0.014,
        side * 0.607,
        seatBase + seatHeight * 0.412,
        0.853,
      ).rotation.x = 0.092
    }
    box(root, upholstery, 1.37, 0.139, 0.51, 0, seatBase - 0.027, 0.735)
  }
  // The broad faces are flat. Only the width needs samples for the rear bend.
  const parcelShelf = van
    ? undefined
    : new Mesh(
        new BoxGeometry(1.42, 0.041, half - 1.31, 6, 1, 1)
          .translate(0, d.belt + 0.014, (half + 0.83) / 2),
        dark,
      )
  for (const side of [-1, 1]) {
    const x = side * seatX
    const y = seatBase + seatHeight / 2
    const beltPath = cabin
      .slice(1, 11)
      .map((ring): Point => [side * (ring[20][0] - 0.024), ring[20][1], 0.093])
    beltPath.unshift([side * (cabinWidth - 0.055), seatBase, 0.093])
    line(dark, 0.016, beltPath)
    const mount = beltPath[8]
    box(root, alloy, 0.026, 0.042, 0.054, ...mount)
    box(
      root,
      trim,
      0.052,
      seatHeight * 0.93,
      0.028,
      x + side * 0.204,
      y,
      seatZ + 0.059,
    ).rotation.x = 0.076
    box(
      root,
      dark,
      0.396,
      seatBase - floor - 0.06,
      0.403,
      x,
      (seatBase + floor - 0.06) / 2,
      seatZ - 0.189,
    )
    box(
      root,
      upholstery,
      0.482,
      0.127,
      0.494,
      x,
      seatBase - 0.026,
      seatZ - 0.217,
    ).rotation.x = 0.062
    for (const edge of [-1, 1])
      box(
        root,
        trim,
        0.069,
        0.108,
        0.425,
        x + edge * 0.211,
        seatBase + 0.003,
        seatZ - 0.23,
      )
    box(
      root,
      taillamp,
      0.035,
      0.045,
      0.051,
      x - side * 0.259,
      seatBase + 0.052,
      seatZ - 0.121,
    )
    // Taper the shoulders and wrap the side bolsters towards the occupant.
    const back = new RoundedBoxGeometry(0.48, seatHeight, 0.125, 2, 0.059)
    const position = back.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      const u = position.getX(i) / 0.24
      const v = position.getY(i) / seatHeight + 0.5
      position.setX(i, 0.24 * u * (1 - 0.19 * v * v))
      position.setZ(i, position.getZ(i) - 0.074 * u ** 4 + 0.046 * (v - 0.5))
    }
    back.computeVertexNormals()
    const cushion = new Mesh(back, upholstery)
    cushion.position.set(x, y, seatZ)
    root.add(cushion)
    for (let row = 1; row < 5; row++) {
      const v = row / 6
      const depth = seatZ - 0.062 + 0.046 * (v - 0.5)
      line(
        trim,
        0.002,
        [-1, 0, 1].map((u): Point => [
          x + u * 0.129,
          seatBase + v * seatHeight,
          depth - 0.008 * u * u,
        ]),
      )
    }
    for (const edge of [-1, 1]) {
      line(
        trim,
        0.012,
        [0.08, 0.4, 0.72, 0.88].map((v): Point => [
          x + edge * 0.176 * (1 - 0.19 * v * v),
          seatBase + seatHeight * v,
          seatZ - 0.079 + 0.046 * (v - 0.5),
        ]),
      )
      box(
        root,
        alloy,
        0.013,
        0.085,
        0.013,
        x + edge * 0.062,
        seatTop,
        seatZ + 0.026,
      )
    }
    box(
      root,
      upholstery,
      0.244,
      0.157,
      0.144,
      x,
      seatTop + 0.089,
      seatZ + 0.032,
    )
    if (!van)
      box(
        root,
        trim,
        0.226,
        0.132,
        0.126,
        x,
        seatBase + seatHeight * 0.923,
        1.037,
      )
  }

  return { headliner, dark, upholstery, lining, display, gauges, steeringWheel, parcelShelf }
}
