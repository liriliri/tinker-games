import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import {
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
  type DetailLevel,
} from '../../../lib/models/detail'
import { Kit } from '../../../lib/models/kit'
import { defineProp } from '../../defineModel'
import models from './models'

export const FERRIS_WHEEL_FOOTPRINT = { width: 22, depth: 14 }
const RADIUS = 17.5
const AXLE_HEIGHT = 22
const CABINS = 24
const CABIN = { width: 1.55, height: 1.72, depth: 1.4 }
const steel = 0x89939b
const brace = 0x626e78
const trim = 0xf0eee7
const red = 0xba3839
const glass = 0x34434d

export const ferrisWheelGeometryKey = (detail: DetailLevel) =>
  'env/ferris-wheel/' + detail

export function ferrisWheelGeometry(detail: DetailLevel = DEFAULT_DETAIL) {
  const high = detail === 'high'
  const low = detail === 'low'
  const k = new Kit()
  const radialSegments = high ? 10 : low ? 4 : 6
  const up = new THREE.Vector3(0, 1, 0)
  const direction = new THREE.Vector3()
  const rotation = new THREE.Quaternion()
  const euler = new THREE.Euler()

  function beam(
    a: THREE.Vector3,
    b: THREE.Vector3,
    radius: number,
    colour: number,
  ) {
    direction.subVectors(b, a)
    const length = direction.length()
    rotation.setFromUnitVectors(up, direction.divideScalar(length))
    euler.setFromQuaternion(rotation)
    k.cyl(radius, length, radialSegments, {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      z: (a.z + b.z) / 2,
      rx: euler.x,
      ry: euler.y,
      rz: euler.z,
      colour,
    })
  }

  function rim(radius: number, tube: number, z: number, colour: number) {
    k.add(
      new THREE.TorusGeometry(radius, tube, radialSegments, low ? 48 : 96),
      {
        y: AXLE_HEIGHT,
        z,
        colour,
        dispose: true,
      },
    )
  }

  const { width, depth } = FERRIS_WHEEL_FOOTPRINT
  k.box(width, 0.28, depth, { y: 0.14, colour: 0x939390 })
  k.box(13.8, 0.32, 4.4, { y: 1.95, z: 0.1, colour: 0xa7aaaa })
  k.box(12.7, 2.65, 3.7, { y: 1.6, z: 4.25, colour: trim })
  k.box(12.95, 0.16, 3.95, { y: 3, z: 4.25, colour: brace })
  k.box(11.8, 1.78, 0.08, { y: 1.64, z: 6.13, colour: glass })
  if (!low) {
    for (let i = -5; i <= 5; i++) {
      k.box(0.075, 1.8, 0.1, { x: i * 1.04, y: 1.64, z: 6.16, colour: steel })
    }
    for (let i = 0; i < 9; i++)
      k.box(2.7, 0.2, 1.8 - i * 0.16, {
        x: 7.9,
        y: 0.38 + i * 0.2,
        z: 0.3,
        colour: 0xa7aaaa,
      })
  }

  for (const side of [-1, 1]) {
    const head = new THREE.Vector3(0, AXLE_HEIGHT, side * 1.55)
    for (const x of [-8.6, 8.6]) {
      const foot = new THREE.Vector3(x, 0.74, side * 5.35)
      k.box(2.6, 0.48, 2.4, { x, y: 0.5, z: foot.z, colour: 0xa7aaaa })
      beam(foot, head, 0.48, steel)
      if (!low)
        beam(
          new THREE.Vector3(x * 0.8, 5.3, foot.z * 0.86),
          new THREE.Vector3(-x * 0.45, 13.4, foot.z * 0.56),
          0.12,
          brace,
        )
    }
    rim(RADIUS, 0.15, side * 0.72, steel)
    if (!low) rim(RADIUS * 0.69, 0.07, side * 0.64, brace)
    if (high) rim(RADIUS * 0.43, 0.06, side * 0.55, brace)
  }
  k.cyl(1.22, 3.65, low ? 12 : 24, {
    y: AXLE_HEIGHT,
    rx: Math.PI / 2,
    colour: steel,
  })

  const cabinShell = high
    ? new RoundedBoxGeometry(CABIN.width, CABIN.height, CABIN.depth, 1, 0.13)
    : null
  for (let i = 0; i < CABINS; i++) {
    const a = ((i + 0.5) / CABINS) * Math.PI * 2
    const x = Math.cos(a) * RADIUS
    const y = AXLE_HEIGHT + Math.sin(a) * RADIUS
    for (const z of [-0.72, 0.72])
      beam(
        new THREE.Vector3(0, AXLE_HEIGHT, z),
        new THREE.Vector3(x, y, z),
        low ? 0.055 : 0.066,
        steel,
      )
    beam(
      new THREE.Vector3(x, y, -0.72),
      new THREE.Vector3(x, y, 0.72),
      0.1,
      brace,
    )
    const { width, height, depth } = CABIN
    const body = { x, y: y - 0.165 - height / 2, colour: red }
    if (cabinShell) k.add(cabinShell, body)
    else k.box(width, height, depth, body)
    k.box(width - 0.11, 0.14, depth - 0.09, { x, y: y - 0.15, colour: trim })
    for (const side of [-1, 1]) {
      k.box(width - 0.3, 0.86, 0.044, {
        x,
        y: y - 0.88,
        z: side * (depth / 2 - 0.008),
        colour: glass,
      })
      k.box(width - 0.08, 0.13, 0.044, {
        x,
        y: y - 1.46,
        z: side * (depth / 2 + 0.005),
        colour: trim,
      })
      k.box(0.04, 0.86, depth - 0.32, {
        x: x + side * (width / 2 - 0.008),
        y: y - 0.88,
        colour: glass,
      })
      if (!low)
        k.box(0.05, 0.88, 0.036, {
          x,
          y: y - 0.88,
          z: side * (depth / 2 + 0.015),
          colour: trim,
        })
    }
  }
  cabinShell?.dispose()
  return k.build()
}

export const ferrisWheel = defineProp<{ detail?: DetailLevel }>(
  models.ferrisWheel,
  {
    parameters: DETAIL_PARAMETERS,
    geometryKey: ({ detail = DEFAULT_DETAIL }) =>
      ferrisWheelGeometryKey(detail),
    materialKey: 'env/ferris-wheel',
    build: ({ detail }) => ferrisWheelGeometry(detail),
    surface: () =>
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.58,
        metalness: 0.2,
        envMapIntensity: 0.65,
      }),
  },
)
