import * as THREE from 'three'
import { distantTyreStackGeometry } from 'tinker-share/models/environments/barriers/tyreStack'
import { trolleyGeometry } from 'tinker-share/models/environments/pitlane/trolley'
import { spareWheelRackGeometry } from 'tinker-share/models/environments/pitlane/spareWheelRack'
import { tecProBlockGeometry } from 'tinker-share/models/environments/barriers/tecProBlock'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { grandstandModuleGeometry } from 'tinker-share/models/environments/trackside/grandstandModule'
import { armcoPostGeometry } from 'tinker-share/models/environments/barriers/armcoPost'
import { armcoGateGeometry } from 'tinker-share/models/environments/barriers/armcoGate'
import { debrisFencePostGeometry } from 'tinker-share/models/environments/barriers/debrisFencePost'
import { marqueeGeometry } from 'tinker-share/models/environments/trackside/marquee'
import { marshalCabinGeometry } from 'tinker-share/models/environments/trackside/marshalCabin'
import { marshalPostGeometry } from 'tinker-share/models/environments/trackside/marshalPost'
import { recoveryCraneGeometry } from 'tinker-share/models/environments/trackside/recoveryCrane'
import { treeLevels } from './environment/trees'
import { woodlandCanopy } from './environment/woodland'
import { figureGeometry } from 'tinker-share/models/characters/people'

// Cell width, detail and shadow distances are in track metres.
interface SceneryRule {
  cell: number
  shadow: number
  range?: number
  detail?: number
  low?: (name: string) => THREE.BufferGeometry
}

const pitEquipment = { cell: 96, shadow: 620, detail: 90 }

const rules: Record<string, SceneryRule> = {
  PitTyreStacks: { ...pitEquipment, low: distantTyreStackGeometry },
  PitTrolleys: { ...pitEquipment, low: () => trolleyGeometry(true) },
  PitSpareWheelRacks: {
    ...pitEquipment,
    low: () => spareWheelRackGeometry('low'),
  },
  MarshalBooths: {
    cell: 96,
    shadow: 140,
    detail: 90,
    low: () => marshalPostGeometry('low'),
  },
  MarshalPostSigns: { cell: 96, shadow: 0, range: 90 },
  StandModules: {
    cell: 120,
    shadow: 320,
    detail: 300,
    low: () => grandstandModuleGeometry('low'),
  },
  Spectators: { cell: 180, shadow: 0, range: 620 },
  People: {
    cell: 32,
    shadow: 75,
    range: 350,
    detail: 90,
    low: (name) => {
      const [, pose, style] = name.split('-')
      return figureGeometry(Number(pose), 'low', Number(style))
    },
  },
  FencePosts: {
    cell: 260,
    shadow: 80,
    range: 460,
    detail: 90,
    low: () => debrisFencePostGeometry('low'),
  },
  BarrierPosts: {
    cell: 300,
    shadow: 75,
    range: 380,
    detail: 90,
    low: () => armcoPostGeometry('low'),
  },
  BarrierGates: {
    cell: 320,
    shadow: 90,
    range: 450,
    detail: 90,
    low: () => armcoGateGeometry('low'),
  },
  TreeTrunks: { cell: 144, shadow: 110, range: 640 },
  Canopy: { cell: 144, shadow: 145, range: 640 },
  Understory: { cell: 80, shadow: 65, range: 210 },
  Woodland: { cell: 480, shadow: 0, range: 1550 },
  WoodlandCanopy: { cell: 145, shadow: 0, range: 1550 },
  'Towers-recoveryCrane': {
    cell: 120,
    shadow: 230,
    detail: 150,
    low: () => recoveryCraneGeometry({ detail: 'low' }),
  },
  Towers: { cell: 420, shadow: 230 },
  FarShrubs: { cell: 192, shadow: 0, range: 780 },
  'Furniture-marquee': {
    cell: 96,
    shadow: 140,
    range: 650,
    detail: 90,
    low: () => marqueeGeometry({ detail: 'low' }),
  },
  'Furniture-cabin': {
    cell: 96,
    shadow: 140,
    range: 650,
    detail: 90,
    low: () => marshalCabinGeometry({ detail: 'low' }),
  },
  Furniture: { cell: 300, shadow: 140, range: 650 },
  ParkedCars: { cell: 250, shadow: 120, range: 600 },
  Coaches: { cell: 300, shadow: 140, range: 700 },
  StagedTyreBands: { cell: 240, shadow: 90, range: 380 },
  StagedTyreStacks: { cell: 240, shadow: 90, range: 380 },
  TyreWalls: { cell: 220, shadow: 105, range: 500 },
  TecPro: { cell: 96, shadow: 120, range: 480 },
}

export function sceneryRule(mesh: THREE.Mesh): SceneryRule | undefined {
  const name = mesh.name || mesh.parent?.name || ''
  const [part, kind] = name.split('-')
  if ((part === 'Canopy' || part === 'TreeTrunks') && kind === 'shrub')
    return rules.Understory
  return rules[name] ?? rules[part]
}

// Share vertex buffers across cells, but keep colours and lighting in instance order.
function instanceCell(
  base: THREE.BufferGeometry,
  instances: THREE.BufferGeometry,
) {
  const geo = new THREE.BufferGeometry()
  geo.setIndex(base.index)
  for (const [name, a] of Object.entries(base.attributes))
    geo.setAttribute(name, a)
  for (const [name, attribute] of Object.entries(instances.attributes))
    if (attribute instanceof THREE.InstancedBufferAttribute)
      geo.setAttribute(name, attribute)
  return geo
}

function lowGeometry(mesh: THREE.Mesh, rule?: SceneryRule) {
  const build = rule?.low
  if (!build) return
  return assets.geometry('env/distant/' + mesh.name, () => build(mesh.name))
}

/** Pin the scene to its low-detail variants even when inspecting it up close. */
export function useLowDetailScenery(root: THREE.Object3D): void {
  root.traverseVisible((object) => {
    if (object instanceof THREE.LOD) {
      object.autoUpdate = false
      const last = object.levels.length - 1
      object.levels.forEach(({ object: level }, index) => {
        level.visible = index === last
      })
      return
    }
    if (!(object instanceof THREE.Mesh)) return
    const rule = sceneryRule(object)
    const tree = /^(Canopy|TreeTrunks)-/.test(object.name)
    const levels = tree ? sceneryLevels(object, rule) : undefined
    if (levels) {
      applySceneryLevel(object, levels, levels.geometries.length - 1)
    } else {
      const low = lowGeometry(object, rule)
      if (!low) return
      object.geometry =
        rule === rules.People || rule === rules.PitSpareWheelRacks
          ? instanceCell(low, object.geometry)
          : low
    }
    if (object instanceof THREE.InstancedMesh) {
      object.boundingBox = null
      object.boundingSphere = null
    }
  })
}

interface ProjectedLod {
  height: number
  thresholds: number[]
}

export type SceneryLevels = {
  geometries: THREE.BufferGeometry[]
  materials?: (THREE.Material | THREE.Material[])[]
  level: number
} & (
  | { distances: number[]; projected?: never }
  | { distances?: never; projected: ProjectedLod }
)

function projectedTreeLod(
  mesh: THREE.Mesh,
  crown: THREE.BufferGeometry,
  thresholds: number[],
): ProjectedLod {
  if (!crown.boundingBox) crown.computeBoundingBox()
  const bounds = crown.boundingBox!
  const world = new THREE.Matrix4()
  let scale: number
  if (mesh instanceof THREE.InstancedMesh) {
    let scaleSquared = 0
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, world)
      world.premultiply(mesh.matrixWorld)
      const e = world.elements
      scaleSquared += e[4] ** 2 + e[5] ** 2 + e[6] ** 2
    }
    // Use the root-mean-square crown scale so a single large tree cannot
    // promote every small tree in the same instance batch.
    scale = Math.sqrt(scaleSquared / Math.max(1, mesh.count))
  } else {
    const e = mesh.matrixWorld.elements
    scale = Math.hypot(e[4], e[5], e[6])
  }
  return { height: (bounds.max.y - bounds.min.y) * scale, thresholds }
}

// Standalone props swap their whole geometry, including in mirror passes.
const propLevels = new WeakMap<THREE.Mesh, SceneryLevels>()
export function setSceneryLevels(mesh: THREE.Mesh, levels: SceneryLevels) {
  mesh.userData.keepWhole = true
  propLevels.set(mesh, levels)
}

export function sceneryLevels(
  mesh: THREE.Mesh,
  rule?: SceneryRule,
): SceneryLevels | undefined {
  const prop = propLevels.get(mesh)
  if (prop) return prop
  const [part, species] = mesh.name.split('-')
  if (part === 'WoodlandCanopy' && (species === 'oak' || species === 'pine')) {
    const [close, near] = treeLevels(`Canopy-${species}`)
    const distant = woodlandCanopy(species)
    return {
      projected: projectedTreeLod(mesh, near, [0.045, 0.015]),
      geometries: [close, near, distant.geometry],
      materials: [mesh.material, mesh.material, distant.material],
      level: 1,
    }
  }
  if (
    (part === 'Canopy' || part === 'TreeTrunks') &&
    (species === 'oak' ||
      species === 'ash' ||
      species === 'pine' ||
      species === 'shrub')
  ) {
    const [close, near, far] = treeLevels(mesh.name)
    const [, crown] =
      part === 'Canopy' && !mesh.name.endsWith('-low')
        ? [close, near]
        : treeLevels(`Canopy-${species}`)
    if (part === 'TreeTrunks') {
      // The branch silhouette can stay on its middle mesh while the crown
      // needs the detailed leaf cards.
      return {
        projected: projectedTreeLod(mesh, crown, [0.07, 0.02]),
        geometries: [close, near, far],
        level: 1,
      }
    }
    const back = mesh.name.endsWith('-low')
    const thresholds =
      species === 'shrub' ? [0.055, 0.018] : [back ? 0.04 : 0.025, 0.011]
    const projected = projectedTreeLod(mesh, crown, thresholds)
    const distant = woodlandCanopy(species, false)
    return {
      projected,
      geometries: [close, near, distant.geometry],
      materials: [mesh.material, mesh.material, distant.material],
      level: 1,
    }
  }
  if (rule === rules.TecPro) {
    const medium = assets.geometry('env/tecpro/medium', () =>
      tecProBlockGeometry('medium'),
    )
    const low = assets.geometry('env/tecpro/low', () =>
      tecProBlockGeometry('low'),
    )
    return {
      distances: [40, 120],
      geometries: [
        mesh.geometry,
        instanceCell(medium, mesh.geometry),
        instanceCell(low, mesh.geometry),
      ],
      level: 0,
    }
  }
  if (!rule?.detail) return
  const far = lowGeometry(mesh, rule)
  if (!far) return
  const current = mesh.geometry
  if (rule !== rules.People)
    return {
      distances: [rule.detail],
      geometries: [
        current,
        rule === rules.PitSpareWheelRacks ? instanceCell(far, current) : far,
      ],
      level: 0,
    }
  const [, pose, style] = mesh.name.split('-')
  const high = assets.geometry(`env/figure-${pose}-${style}/high`, () =>
    figureGeometry(Number(pose), 'high', Number(style)),
  )
  return {
    distances: [12, rule.detail],
    geometries: [
      instanceCell(high, current),
      current,
      instanceCell(far, current),
    ],
    level: 1,
  }
}

export function applySceneryLevel(
  mesh: THREE.Mesh,
  lod: SceneryLevels,
  level: number,
): void {
  mesh.geometry = lod.geometries[level]
  if (lod.materials) mesh.material = lod.materials[level]
}

// Cross multiple thresholds on camera cuts. Keep a dead band around each boundary.
export function sceneryLevelAtDistance(
  lod: SceneryLevels,
  distance: number,
  halfProjectionY: number,
  hysteresis = 0.1,
): number {
  let level = lod.level
  if (lod.projected) {
    const { height, thresholds } = lod.projected
    const screenHeight = (height * halfProjectionY) / Math.max(1, distance)
    while (
      level < thresholds.length &&
      screenHeight < thresholds[level] * (1 - hysteresis)
    )
      level++
    while (level > 0 && screenHeight > thresholds[level - 1] * (1 + hysteresis))
      level--
  } else {
    const { distances } = lod
    while (
      level < distances.length &&
      distance > distances[level] * (1 + hysteresis)
    )
      level++
    while (level > 0 && distance < distances[level - 1] * (1 - hysteresis))
      level--
  }
  return level
}

export function updateSceneryLevel(
  mesh: THREE.Mesh,
  lod: SceneryLevels,
  distance: number,
  halfProjectionY: number,
): void {
  const level = sceneryLevelAtDistance(lod, distance, halfProjectionY)
  if (level === lod.level) return
  lod.level = level
  applySceneryLevel(mesh, lod, level)
}
