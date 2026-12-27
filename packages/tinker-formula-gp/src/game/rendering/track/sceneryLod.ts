import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { grandstandModuleGeometry } from 'tinker-share/models/environments/trackside/grandstandModule'
import { debrisFencePostGeometry } from 'tinker-share/models/environments/trackside/debrisFencePost'
import { marqueeGeometry } from 'tinker-share/models/environments/signage/marquee'
import { marshalCabinGeometry } from 'tinker-share/models/environments/signage/marshalCabin'
import { marshalPostGeometry } from 'tinker-share/models/environments/signage/marshalPost'
import { recoveryCraneGeometry } from 'tinker-share/models/environments/trackside/recoveryCrane'
import { solidTreeFoliage, treeLevels } from './environment/trees'
import { figureGeometry } from 'tinker-share/models/characters/people'

// Cell width, detail and shadow distances are in track metres.
interface SceneryRule {
  cell: number
  shadow: number
  range?: number
  detail?: number
  compact?: (name: string) => THREE.BufferGeometry
}

const rules: Record<string, SceneryRule> = {
  MarshalBooths: {
    cell: 96,
    shadow: 140,
    detail: 90,
    compact: () => marshalPostGeometry('low'),
  },
  StandModules: {
    cell: 120,
    shadow: 320,
    detail: 300,
    compact: () => grandstandModuleGeometry(true),
  },
  Spectators: { cell: 180, shadow: 0, range: 620 },
  People: {
    cell: 32,
    shadow: 75,
    range: 350,
    detail: 90,
    compact: (name) => {
      const [, pose, style] = name.split('-')
      return figureGeometry(Number(pose), true, 'low', Number(style))
    },
  },
  FencePosts: {
    cell: 260,
    shadow: 80,
    range: 460,
    detail: 90,
    compact: () => debrisFencePostGeometry(true),
  },
  BarrierPosts: { cell: 300, shadow: 75, range: 380 },
  BarrierGates: { cell: 320, shadow: 90, range: 450 },
  TreeTrunks: { cell: 144, shadow: 110, range: 640 },
  Canopy: { cell: 144, shadow: 145, range: 640 },
  Understory: { cell: 120, shadow: 75, range: 285 },
  Woodland: { cell: 480, shadow: 0, range: 1550 },
  Bushes: { cell: 320, shadow: 110, range: 560 },
  'Towers-recoveryCrane': {
    cell: 120,
    shadow: 230,
    detail: 150,
    compact: () => recoveryCraneGeometry({ detail: 'low' }),
  },
  Towers: { cell: 420, shadow: 230 },
  Hedgerows: { cell: 192, shadow: 0, range: 780 },
  'Furniture-marquee': {
    cell: 96,
    shadow: 140,
    range: 650,
    detail: 90,
    compact: () => marqueeGeometry({ detail: 'low' }),
  },
  'Furniture-cabin': {
    cell: 96,
    shadow: 140,
    range: 650,
    detail: 90,
    compact: () => marshalCabinGeometry({ detail: 'low' }),
  },
  Furniture: { cell: 300, shadow: 140, range: 650 },
  ParkedCars: { cell: 250, shadow: 120, range: 600 },
  Coaches: { cell: 300, shadow: 140, range: 700 },
  StagedTyreBands: { cell: 240, shadow: 90, range: 380 },
  StagedTyreStacks: { cell: 240, shadow: 90, range: 380 },
  TyreWalls: { cell: 220, shadow: 105, range: 500 },
  TecPro: { cell: 210, shadow: 120, range: 480 },
}

export function sceneryRule(mesh: THREE.Mesh): SceneryRule | undefined {
  const name = mesh.name || mesh.parent?.name || ''
  const [part, kind] = name.split('-')
  if ((part === 'Canopy' || part === 'TreeTrunks') && kind === 'shrub')
    return rules.Understory
  return rules[name] ?? rules[part]
}

// Share vertex buffers across cells, but keep colours and lighting in instance order.
function figureCell(
  base: THREE.BufferGeometry,
  instances: THREE.BufferGeometry,
) {
  const geo = new THREE.BufferGeometry()
  geo.setIndex(base.index)
  for (const [name, a] of Object.entries(base.attributes))
    geo.setAttribute(name, a)
  for (const name of ['aKit', 'aSkin', 'aFill'])
    geo.setAttribute(name, instances.getAttribute(name))
  return geo
}

export interface SceneryLevels {
  distances: number[]
  geometries: THREE.BufferGeometry[]
  materials?: (THREE.Material | THREE.Material[])[]
  level: number
}

export function sceneryLevels(
  mesh: THREE.Mesh,
  rule?: SceneryRule,
): SceneryLevels | undefined {
  if (mesh.name.endsWith('-low')) return
  if (
    rule === rules.TreeTrunks ||
    rule === rules.Canopy ||
    rule === rules.Understory
  ) {
    return {
      distances: rule === rules.Understory ? [105, 260] : [235, 470],
      materials:
        rule === rules.Canopy
          ? [solidTreeFoliage(), mesh.material, mesh.material]
          : undefined,
      geometries: treeLevels(mesh.name),
      level: 1,
    }
  }
  const build = rule?.compact
  if (!build || !rule.detail) return
  const far = assets.geometry('env/distant/' + mesh.name, () =>
    build(mesh.name),
  )
  const low = mesh.geometry
  if (rule !== rules.People)
    return { distances: [rule.detail], geometries: [low, far], level: 0 }
  const [, pose, style] = mesh.name.split('-')
  function detailed(detail: 'high' | 'medium') {
    const base = assets.geometry(`env/figure-${pose}-${style}/${detail}`, () =>
      figureGeometry(Number(pose), false, detail, Number(style)),
    )
    return figureCell(base, low)
  }
  return {
    distances: [12, 35, rule.detail],
    geometries: [
      detailed('high'),
      detailed('medium'),
      low,
      figureCell(far, low),
    ],
    level: 2,
  }
}

// Cross multiple thresholds on camera cuts. Keep a dead band around each boundary.
export function updateSceneryLevel(
  mesh: THREE.Mesh,
  lod: SceneryLevels,
  distance: number,
) {
  const { distances, geometries } = lod
  let level = lod.level
  while (level < distances.length && distance > distances[level] * 1.1) level++
  while (level > 0 && distance < distances[level - 1] * 0.9) level--
  if (level === lod.level) return
  lod.level = level
  mesh.geometry = geometries[level]
  if (lod.materials) mesh.material = lod.materials[level]
}
