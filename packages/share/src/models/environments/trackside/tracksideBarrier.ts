import {
  BoxGeometry,
  type BufferGeometry,
  ExtrudeGeometry,
  Group,
  DoubleSide,
  PlaneGeometry,
  Mesh,
  MeshStandardMaterial,
  Shape,
  Vector2,
  type Material,
} from 'three'
import { assets } from '../../../lib/models/assets'
import { chainLink } from '../../../textures/materials/chainLink'
import {
  createInstance,
  defineModel,
  type ModelDefinition,
} from '../../defineModel'
import { ARMCO_PROFILE } from './armcoProfile'
import { ARMCO_POST_HEIGHT } from './armcoPost'
import { ARMCO_GATE_HEIGHT } from './armcoGate'
import {
  DEBRIS_FENCE_CLEATS,
  DEBRIS_FENCE_POST_HEIGHT,
} from './debrisFencePost'
import { tracksidePostParts, type TracksidePostOptions } from './tracksidePost'

interface TracksideBarrierOptions extends TracksidePostOptions {
  length?: number
}

const barrierDefaults = {
  armco: { length: 6, height: ARMCO_POST_HEIGHT },
  'armco-gate': { length: 9, height: ARMCO_GATE_HEIGHT },
  'debris-fence': { length: 12, height: DEBRIS_FENCE_POST_HEIGHT },
} as const

function createTracksideBarrier(options: TracksideBarrierOptions) {
  const fence = options.type === 'debris-fence'
  const gate = options.type === 'armco-gate'
  const length = options.length ?? barrierDefaults[options.type].length
  if (!Number.isFinite(length) || length <= 0) {
    throw new RangeError('Invalid trackside barrier length')
  }
  const content = new Group()
  const post = tracksidePostParts(options)
  const ordinary = gate
    ? tracksidePostParts({
        ...options,
        type: 'armco',
        height:
          options.height === undefined
            ? undefined
            : options.height * (ARMCO_POST_HEIGHT / ARMCO_GATE_HEIGHT),
      })
    : post
  const half = length / 2
  const opening = Math.min(1, length / 6)
  const spans = gate
    ? [
        [-half, -opening],
        [opening, half],
      ]
    : [[-half, half]]
  for (const [start, end] of spans) {
    const bays = Math.max(
      1,
      Math.min(128, Math.ceil((end - start) / (fence ? 6 : 2))),
    )
    for (let i = 0; i <= bays; i++) {
      const part = gate && end === -opening && i === bays ? post : ordinary
      const mesh = new Mesh(part.geometry, part.material)
      mesh.position.x = start + ((end - start) * i) / bays
      mesh.castShadow = mesh.receiveShadow = true
      content.add(mesh)
    }
  }

  post.geometry.computeBoundingBox()
  const height = post.geometry.boundingBox!.max.y
  const resources = new Set<BufferGeometry | Material>()
  if (post.owned) resources.add(post.geometry)
  if (gate && ordinary.owned) resources.add(ordinary.geometry)

  if (fence) {
    const upright = height * 0.78
    const rise = height * 0.215
    const bend = 0.63
    const bottom = height * 0.08
    const material = new MeshStandardMaterial({
      map: assets.texture('env/trackside-preview-chain-link', () =>
        chainLink.create(),
      ),
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
    })
    resources.add(material)
    const panels = [
      { span: upright - bottom, y: (upright + bottom) / 2, z: 0.04, tilt: 0 },
      {
        span: Math.hypot(rise, bend),
        y: upright + rise / 2,
        z: 0.04 - bend / 2,
        tilt: -Math.atan2(bend, rise),
      },
    ]
    for (const { span, y, z, tilt } of panels) {
      const geometry = new PlaneGeometry(length, span)
      const uv = geometry.attributes.uv
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (uv.getX(i) * length) / 0.8, (uv.getY(i) * span) / 0.8)
      }
      const mesh = new Mesh(geometry, material)
      mesh.position.set(0, y, z)
      mesh.rotation.x = tilt
      content.add(mesh)
      resources.add(geometry)
    }
    const railThickness = Math.min(0.045, height * 0.04)
    const railDepth = 0.045
    const railGeometry = new BoxGeometry(length, railThickness, railDepth)
    const railMaterial = new MeshStandardMaterial({
      color: 0x656e74,
      metalness: 0.65,
      roughness: 0.58,
    })
    resources.add(railGeometry)
    resources.add(railMaterial)
    const cleats = DEBRIS_FENCE_CLEATS
    const cleatRailZ = cleats.z + (cleats.depth - railDepth) / 2
    const cleatRails = cleats.heights.map((y) => [
      (y * height) / DEBRIS_FENCE_POST_HEIGHT,
      cleatRailZ,
    ])
    for (const [y, z] of [
      ...cleatRails,
      [bottom, 0.07],
      [upright, 0.07],
      [upright + rise - railThickness / 2, 0.04 - bend],
    ]) {
      const rail = new Mesh(railGeometry, railMaterial)
      rail.position.set(0, y, z)
      content.add(rail)
    }
  } else {
    const material = new MeshStandardMaterial({
      color: 0xa9afb4,
      metalness: 0.58,
      roughness: 0.55,
    })
    resources.add(material)
    const railHeight = height / (gate ? ARMCO_GATE_HEIGHT : ARMCO_POST_HEIGHT)
    // Offset the shared profile so the back of the beam sits against the spacers.
    const skin = ARMCO_PROFILE.map(([offset, y]) => [
      offset - 0.25,
      y * railHeight,
    ])
    const profile = new Shape()
    profile.setFromPoints([
      ...skin.map(([x, y]) => new Vector2(x, y)),
      ...skin
        .slice()
        .reverse()
        .map(([x, y]) => new Vector2(x + 0.013, y)),
    ])
    profile.closePath()
    const sections = spans.map(([start, end]) => ({
      start,
      length: end - start,
      angle: 0,
    }))
    if (gate)
      sections.push({
        start: -opening,
        length: 2 * opening - Math.min(0.04, opening * 0.1),
        angle: -Math.PI / 3,
      })
    for (const section of sections) {
      const geometry = new ExtrudeGeometry(profile, {
        depth: section.length,
        bevelEnabled: false,
      }).rotateY(Math.PI / 2)
      resources.add(geometry)
      const beam = new Mesh(geometry, material)
      beam.position.set(section.start, 0, section.angle ? 0.13 : 0)
      beam.rotation.y = section.angle
      beam.castShadow = beam.receiveShadow = true
      content.add(beam)
    }
  }

  return createInstance(content, {
    origin: 'ground',
    owned: (mesh) =>
      [mesh.geometry, mesh.material]
        .flat()
        .filter((resource) => resources.has(resource)),
  })
}

export function withTracksideBarrierPreview<Options>(
  model: ModelDefinition<Options>,
  type: TracksidePostOptions['type'],
): ModelDefinition<
  Options,
  Pick<TracksideBarrierOptions, 'length' | 'height'>
> {
  const defaults = barrierDefaults[type]
  return defineModel({
    ...model,
    parameters: {
      length: {
        label: 'Section length',
        initial: defaults.length,
        min: 3,
        max: 24,
        step: 0.5,
      },
      height: {
        label: 'Post height',
        initial: defaults.height,
        min: type === 'debris-fence' ? 2 : 0.6,
        max: type === 'debris-fence' ? 8 : 3,
        step: 0.01,
      },
    },
    createPreview: (options) => createTracksideBarrier({ ...options, type }),
  })
}
