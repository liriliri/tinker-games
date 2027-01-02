import * as THREE from 'three'
import { Kit } from '../../../lib/models/kit'
import { clamp } from '../../../lib/math'

import models from './models'
import { defineProp } from '../../defineModel'
import { applyInstanceMaskTint } from '../share/materials'

const HEIGHT = 1.2
const HALF_WIDTH = 0.29
const NOSE_CENTER = -0.46
const TAIL = 0.75
const GROOVES = [0.29, 0.585, 0.88]
export const TECPRO_BLOCK_PITCH = TAIL - NOSE_CENTER + 0.018

type Outline = THREE.Vector2[]

function arc(
  center: number,
  radius: number,
  reverse: boolean,
  direction: number,
  segments = 12,
) {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const t = (i / segments - 0.5) * Math.PI * (reverse ? -1 : 1)
    return new THREE.Vector2(
      center + direction * radius * Math.cos(t),
      radius * Math.sin(t),
    )
  })
}

function ringsGeometry(rings: THREE.Vector3[][], inward = false) {
  const count = rings[0].length
  const positions = rings.flatMap((ring) => ring.flatMap((p) => p.toArray()))
  const indices: number[] = []
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < count; i++) {
      const a = j * count + i
      const b = j * count + ((i + 1) % count)
      const c = a + count
      const d = b + count
      if (inward) indices.push(a, c, b, b, c, d)
      else indices.push(a, b, c, b, d, c)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  )
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function cap(outline: Outline, y: number, hole?: Outline) {
  const toPlan = (p: THREE.Vector2) => new THREE.Vector2(p.x, -p.y)
  const shape = new THREE.Shape(outline.map(toPlan))
  if (hole) shape.holes.push(new THREE.Path(hole.map(toPlan)))
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, y, 0)
}

export function tecProBlockGeometry(
  detail: 'high' | 'medium' | 'low' = 'high',
): THREE.BufferGeometry {
  if (detail === 'low') {
    const outline = [
      ...arc(NOSE_CENTER, HALF_WIDTH, false, -1, 3),
      ...arc(TAIL, HALF_WIDTH, true, -1, 3),
    ]
    const rings = [0, HEIGHT].map((height) =>
      outline.map(({ x, y }) => new THREE.Vector3(x, height, y)),
    )
    return new Kit(0.5)
      .add(ringsGeometry(rings), { mask: 1, dispose: true })
      .add(cap(outline, HEIGHT), { mask: 1, dispose: true })
      .build()
  }
  const medium = detail === 'medium'
  const segments = medium ? 4 : 12
  const outline = [
    ...arc(NOSE_CENTER, HALF_WIDTH, false, -1, segments),
    new THREE.Vector2(0.48, HALF_WIDTH),
    new THREE.Vector2(0.62, HALF_WIDTH),
    ...arc(TAIL, HALF_WIDTH, true, -1, segments),
    new THREE.Vector2(0.62, -HALF_WIDTH),
    new THREE.Vector2(0.48, -HALF_WIDTH),
  ]
  const heights = medium
    ? [[0, 0], ...GROOVES.map((y) => [y, 0.012]), [HEIGHT, 0]]
    : [
        [0, 0.008],
        [0.018, 0],
        ...GROOVES.flatMap((y) => [
          [y - 0.014, 0],
          [y - 0.004, 0.012],
          [y + 0.004, 0.012],
          [y + 0.014, 0],
        ]),
        [HEIGHT - 0.018, 0],
        [HEIGHT, 0.008],
      ]
  const rings = heights.map(([y, depth]) =>
    outline.map(({ x, y: z }) => {
      const inset =
        depth * (y === 0 || y === HEIGHT ? 1 : clamp((0.67 - x) / 0.19, 0, 1))
      return new THREE.Vector3(
        x + (x < NOSE_CENTER ? (inset * (NOSE_CENTER - x)) / HALF_WIDTH : 0),
        y,
        z * (1 - inset / HALF_WIDTH),
      )
    }),
  )
  const top = rings[rings.length - 1].map((p) => new THREE.Vector2(p.x, p.z))
  const k = new Kit(0.5).add(ringsGeometry(rings), { mask: 1, dispose: true })
  if (medium) {
    k.add(cap(top, HEIGHT), { mask: 1, dispose: true })
  } else {
    const pocket = [
      ...arc(-0.31, 0.103, false, -1),
      ...arc(0.32, 0.103, true, 1),
    ]
    const floor = pocket.map((p) => p.clone().multiplyScalar(0.95))
    const pocketY = HEIGHT - 0.022
    k.add(cap(top, HEIGHT, pocket), { mask: 1, dispose: true })
      .add(cap(floor, pocketY), { mask: 1, colour: 0xc2c2c2, dispose: true })
      .add(
        ringsGeometry(
          [
            floor.map((p) => new THREE.Vector3(p.x, pocketY, p.y)),
            pocket.map((p) => new THREE.Vector3(p.x, HEIGHT, p.y)),
          ],
          true,
        ),
        { mask: 1, colour: 0xa8a8a8, dispose: true },
      )
      .add(
        cap(
          rings[0].map((p) => new THREE.Vector2(p.x, -p.z)),
          0,
        ).rotateX(Math.PI),
        { mask: 1, dispose: true },
      )

    for (const y of [0.155, 0.66, 1.035]) {
      k.box(0.005, 0.108, 0.014, {
        x: NOSE_CENTER - HALF_WIDTH,
        y,
        colour: 0x292a2c,
      })
    }
  }
  const geometry = k.build()
  const { position, color, aMask } = geometry.attributes
  for (let i = 0; i < position.count; i++) {
    if (!aMask.getX(i)) continue
    const y = position.getY(i)
    const groove = GROOVES.some((height) => Math.abs(height - y) < 0.005)
    const factor = (groove ? 0.64 : 1) * (0.73 + 0.27 * clamp(y / 0.55, 0, 1))
    color.setXYZ(
      i,
      color.getX(i) * factor,
      color.getY(i) * factor,
      color.getZ(i) * factor,
    )
  }
  return geometry
}

export function tecProMaterial(): THREE.Material {
  return applyInstanceMaskTint(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.0,
      envMapIntensity: 0.7,
    }),
    'aTec',
    'apex-tecpro-mask',
  )
}

/** TecPro impact block — the red/blue interlocking barrier element. */
export const tecProBlock = defineProp<{ detail?: 'high' | 'medium' | 'low' }>(
  models.tecProBlock,
  {
    parameters: {
      detail: {
        label: 'Detail',
        initial: 'High',
        choices: { High: 'high', Medium: 'medium', Low: 'low' },
      },
    },
    geometryKey: ({ detail = 'high' } = {}) =>
      detail === 'high' ? 'env/tecpro' : `env/tecpro/${detail}`,
    materialKey: 'env/tecproMat',
    build: ({ detail = 'high' }: { detail?: 'high' | 'medium' | 'low' } = {}) =>
      tecProBlockGeometry(detail),
    surface: tecProMaterial,
    tint: { attribute: 'aTec', colour: 0xb8b9b8 },
  },
)
