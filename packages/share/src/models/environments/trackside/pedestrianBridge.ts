import * as THREE from 'three'
import { assets } from '../../../lib/models/assets'
import {
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
  type DetailLevel,
} from '../../../lib/models/detail'
import { Kit } from '../../../lib/models/kit'
import { createInstance, defineModel } from '../../defineModel'
import models from './models'

export const DEFAULT_PEDESTRIAN_BRIDGE_SPAN = 32
export const MAX_PEDESTRIAN_BRIDGE_SPAN = 72
const DECK_Y = 6.14
export const PEDESTRIAN_BRIDGE_CLEARANCE = 5.7
const DECK_THICKNESS = DECK_Y - PEDESTRIAN_BRIDGE_CLEARANCE
const DECK_HALF_DEPTH = 1.6
const END_EXTENSION = 4.3
const ROOF_Y = DECK_Y + 2.85
const STAIR_WIDTH = 1.48
const STEPS = 18
const TREAD = 0.29
const RAIL_HEIGHT = 1.1

const steel = 0x454e5b
const trim = 0xbfc6ce
const concrete = 0x8e9294
const red = 0xc53d40

export function pedestrianBridgeFooting(span: number, side: number) {
  const front = DECK_HALF_DEPTH + STEPS * TREAD + 1.5
  const back = -1.75
  return {
    width: END_EXTENSION,
    depth: front - back,
    x: side * (span / 2 + END_EXTENSION / 2),
    z: (front + back) / 2,
  }
}

interface PedestrianBridgeOptions {
  span?: number
  detail?: DetailLevel
  footing?: readonly [left: number, right: number]
}

function buildGeometry(
  span: number,
  detail: DetailLevel,
  footing: readonly [number, number],
) {
  const k = new Kit()
  const glazing = detail === 'low' ? null : new Kit()
  const high = detail === 'high'
  const railPostSpacing = high ? 1.25 : detail === 'medium' ? 2 : 3.25
  const half = span / 2
  const edge = half + END_EXTENSION
  const midY = DECK_Y / 2
  const stairEnd = DECK_HALF_DEPTH + STEPS * TREAD
  const up = new THREE.Vector3(0, 1, 0)
  const offset = new THREE.Vector3(0, RAIL_HEIGHT, 0)

  function beam(
    a: THREE.Vector3,
    b: THREE.Vector3,
    width: number,
    colour: number,
  ) {
    const delta = b.clone().sub(a)
    const length = delta.length()
    const centre = a.clone().addScaledVector(delta, 0.5)
    const rotation = new THREE.Euler().setFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(up, delta.divideScalar(length)),
    )
    k.box(width, length, width, {
      x: centre.x,
      y: centre.y,
      z: centre.z,
      rx: rotation.x,
      ry: rotation.y,
      rz: rotation.z,
      colour,
    })
  }

  function rail(a: THREE.Vector3, b: THREE.Vector3) {
    const topA = a.clone().add(offset)
    const topB = b.clone().add(offset)
    beam(topA, topB, 0.055, trim)
    const panels = Math.max(1, Math.ceil(a.distanceTo(b) / railPostSpacing))
    for (let i = 0; i <= panels; i++) {
      const foot = a.clone().lerp(b, i / panels)
      beam(foot, foot.clone().add(offset), 0.046, steel)
    }
    if (!glazing) {
      beam(
        a.clone().addScaledVector(offset, 0.49),
        b.clone().addScaledVector(offset, 0.49),
        0.038,
        trim,
      )
      return
    }
    const pane = new THREE.BufferGeometry()
    pane.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          a.x,
          a.y + 0.12,
          a.z,
          b.x,
          b.y + 0.12,
          b.z,
          b.x,
          topB.y - 0.08,
          b.z,
          a.x,
          topA.y - 0.08,
          a.z,
        ],
        3,
      ),
    )
    pane.setIndex([0, 1, 2, 0, 2, 3])
    pane.computeVertexNormals()
    glazing.add(pane, { dispose: true })
  }

  function stair(x: number, startY: number, endY: number) {
    const steps = Math.max(STEPS, Math.ceil(Math.abs(endY - startY) / 0.175))
    const startZ = stairEnd - steps * TREAD
    const rise = (endY - startY) / steps
    for (let step = 0; step < steps; step++) {
      const y = startY + (step + 1) * rise
      const z = startZ + (step + 0.5) * TREAD
      k.box(STAIR_WIDTH, 0.085, TREAD, {
        x,
        y: y - 0.0425,
        z,
        colour: concrete,
      })
      if (high)
        k.box(STAIR_WIDTH - 0.07, 0.013, 0.028, {
          x,
          y: y + 0.006,
          z: z - Math.sign(rise) * 0.125,
          colour: trim,
        })
    }
    for (const dx of [-STAIR_WIDTH / 2, STAIR_WIDTH / 2]) {
      beam(
        new THREE.Vector3(
          x + dx,
          startY > endY ? startY - 0.14 : startY + 0.09,
          startZ,
        ),
        new THREE.Vector3(x + dx, endY - 0.14, stairEnd),
        0.18,
        steel,
      )
      rail(
        new THREE.Vector3(x + dx, startY, startZ),
        new THREE.Vector3(x + dx, endY, stairEnd),
      )
    }
  }

  k.box(edge * 2, DECK_THICKNESS, DECK_HALF_DEPTH * 2, {
    y: DECK_Y - DECK_THICKNESS / 2,
    colour: steel,
  })
  k.box(edge * 2 + 0.2, 0.21, DECK_HALF_DEPTH * 2 + 0.55, {
    y: ROOF_Y,
    colour: trim,
  })
  const bays = Math.ceil(span / 4)
  for (const side of [-1, 1]) {
    const z = side * DECK_HALF_DEPTH
    beam(
      new THREE.Vector3(-edge, DECK_Y + 0.04, z),
      new THREE.Vector3(edge, DECK_Y + 0.04, z),
      0.17,
      steel,
    )
    beam(
      new THREE.Vector3(-edge, ROOF_Y - 0.14, z),
      new THREE.Vector3(edge, ROOF_Y - 0.14, z),
      0.16,
      steel,
    )
    for (let i = 0; i < bays; i++) {
      const a = -edge + (i / bays) * edge * 2
      const b = -edge + ((i + 1) / bays) * edge * 2
      beam(
        new THREE.Vector3(a, DECK_Y + 0.09, z),
        new THREE.Vector3(a, ROOF_Y - 0.15, z),
        0.13,
        steel,
      )
      beam(
        new THREE.Vector3(a, i % 2 ? ROOF_Y - 0.15 : DECK_Y + 0.09, z),
        new THREE.Vector3(b, i % 2 ? DECK_Y + 0.09 : ROOF_Y - 0.15, z),
        0.18,
        steel,
      )
      if (side === 1 && high)
        beam(
          new THREE.Vector3(a, ROOF_Y - 0.2, -DECK_HALF_DEPTH),
          new THREE.Vector3(a, ROOF_Y - 0.2, DECK_HALF_DEPTH),
          0.085,
          steel,
        )
    }
    beam(
      new THREE.Vector3(edge, DECK_Y + 0.09, z),
      new THREE.Vector3(edge, ROOF_Y - 0.15, z),
      0.13,
      steel,
    )
    for (const x of [-edge + 1.7, -span * 0.22, span * 0.22, edge - 1.7])
      k.box(2.9, 0.18, 0.04, {
        x,
        y: ROOF_Y,
        z: side * (DECK_HALF_DEPTH + 0.28),
        colour: red,
      })
  }

  const innerFlight = half + 0.9
  const outerFlight = half + 2.82
  const stairHalf = STAIR_WIDTH / 2
  rail(
    new THREE.Vector3(-edge, DECK_Y, -DECK_HALF_DEPTH),
    new THREE.Vector3(edge, DECK_Y, -DECK_HALF_DEPTH),
  )
  for (const [a, b] of [
    [-edge, -innerFlight - stairHalf],
    [-innerFlight + stairHalf, innerFlight - stairHalf],
    [innerFlight + stairHalf, edge],
  ])
    rail(
      new THREE.Vector3(a, DECK_Y, DECK_HALF_DEPTH),
      new THREE.Vector3(b, DECK_Y, DECK_HALF_DEPTH),
    )

  for (const side of [-1, 1]) {
    const groundY = footing[side > 0 ? 1 : 0]
    const pierX = side * (half + 1.05)
    const deckBottom = DECK_Y - DECK_THICKNESS
    for (const z of [-1.1, 1.1]) {
      k.box(1.32, 0.24, 1.24, {
        x: pierX,
        y: groundY + 0.12,
        z,
        colour: concrete,
      })
      k.box(0.7, deckBottom - groundY - 0.24, 0.64, {
        x: pierX,
        y: (deckBottom + groundY + 0.24) / 2,
        z,
        colour: steel,
      })
    }
    rail(
      new THREE.Vector3(side * edge, DECK_Y, -DECK_HALF_DEPTH),
      new THREE.Vector3(side * edge, DECK_Y, DECK_HALF_DEPTH),
    )
    stair(side * innerFlight, DECK_Y, midY)
    stair(side * outerFlight, groundY, midY)
    const landingX = (side * (innerFlight + outerFlight)) / 2
    const landingWidth = outerFlight - innerFlight + STAIR_WIDTH
    k.box(landingWidth, 0.25, 1.5, {
      x: landingX,
      y: midY - 0.125,
      z: stairEnd + 0.75,
      colour: steel,
    })
    const left = landingX - landingWidth / 2
    const right = landingX + landingWidth / 2
    rail(
      new THREE.Vector3(left, midY, stairEnd),
      new THREE.Vector3(left, midY, stairEnd + 1.5),
    )
    rail(
      new THREE.Vector3(left, midY, stairEnd + 1.5),
      new THREE.Vector3(right, midY, stairEnd + 1.5),
    )
    rail(
      new THREE.Vector3(right, midY, stairEnd + 1.5),
      new THREE.Vector3(right, midY, stairEnd),
    )
    k.box(0.27, midY - groundY - 0.25, 0.29, {
      x: landingX,
      y: (midY + groundY - 0.25) / 2,
      z: stairEnd + 0.82,
      colour: steel,
    })
  }
  return { structure: k.build(), glazing: glazing?.build() }
}

export const pedestrianBridge = defineModel({
  ...models.pedestrianBridge,
  parameters: {
    ...DETAIL_PARAMETERS,
    span: {
      label: 'Span (m)',
      initial: DEFAULT_PEDESTRIAN_BRIDGE_SPAN,
      min: 18,
      max: MAX_PEDESTRIAN_BRIDGE_SPAN,
      step: 1,
    },
  },
  create({
    detail = DEFAULT_DETAIL,
    span = DEFAULT_PEDESTRIAN_BRIDGE_SPAN,
    footing = [0, 0],
  }: PedestrianBridgeOptions = {}) {
    const geometry = assets.get(
      `env/pedestrian-bridge/${span}/${detail}/${footing.join('/')}`,
      () => buildGeometry(span, detail, footing),
      ({ structure, glazing }) => {
        structure.dispose()
        glazing?.dispose()
      },
    )
    const group = new THREE.Group()
    const bridge = new THREE.Mesh(
      geometry.structure,
      assets.material(
        'env/pedestrian-bridge',
        () =>
          new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.63,
            metalness: 0.24,
          }),
      ),
    )
    bridge.castShadow = bridge.receiveShadow = true
    group.add(bridge)
    if (geometry.glazing) {
      const glass = new THREE.Mesh(
        geometry.glazing,
        assets.material(
          'env/pedestrian-bridge-glass',
          () =>
            new THREE.MeshStandardMaterial({
              color: 0xa9c7d6,
              opacity: 0.32,
              transparent: true,
              depthWrite: false,
              side: THREE.DoubleSide,
              roughness: 0.22,
            }),
        ),
      )
      group.add(glass)
    }
    return createInstance(group, { origin: 'native', owned: () => [] })
  },
})
