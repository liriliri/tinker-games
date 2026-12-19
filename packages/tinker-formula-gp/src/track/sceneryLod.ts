import * as THREE from 'three'
import { assets } from 'tinker-share/models/vehicles/formula1'
import { grandstandModuleGeometry } from 'tinker-share/models/environments/trackside/grandstandModule'
import { debrisFencePostGeometry } from 'tinker-share/models/environments/trackside/debrisFencePost'
import { treeTrunkGeometry } from 'tinker-share/models/environments/vegetation/treeTrunk'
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
  StandModules: {
    cell: 120,
    shadow: 320,
    detail: 180,
    compact: () => grandstandModuleGeometry(true),
  },
  Spectators: { cell: 180, shadow: 0, range: 620 },
  People: {
    cell: 160,
    shadow: 75,
    range: 350,
    detail: 90,
    compact: (name) => figureGeometry(Number(name.split('-')[1]), true),
  },
  FencePosts: {
    cell: 160,
    shadow: 80,
    range: 460,
    detail: 90,
    compact: () => debrisFencePostGeometry(true),
  },
  BarrierPosts: { cell: 200, shadow: 75, range: 380 },
  BarrierGates: { cell: 220, shadow: 90, range: 450 },
  TreeTrunks: {
    cell: 420,
    shadow: 140,
    detail: 110,
    compact: () => treeTrunkGeometry(true),
  },
  Canopy: { cell: 460, shadow: 190 },
  Bushes: { cell: 320, shadow: 110, range: 560 },
  Towers: { cell: 420, shadow: 230 },
  Hedgerows: { cell: 400, shadow: 0, range: 780 },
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
  return rules[name.split('-')[0]]
}

export function compactGeometry(mesh: THREE.Mesh, rule?: SceneryRule) {
  const build = rule?.compact
  if (!build) return
  const base = assets.geometry('env/distant/' + mesh.name, () =>
    build(mesh.name),
  )
  if (!mesh.name.startsWith('People-')) return base
  // Each cell has its own per-instance colours and lighting.
  const geo = new THREE.BufferGeometry()
  geo.setIndex(base.index)
  for (const [name, a] of Object.entries(base.attributes))
    geo.setAttribute(name, a)
  for (const name of ['aKit', 'aSkin', 'aFill'])
    geo.setAttribute(name, mesh.geometry.getAttribute(name))
  return geo
}
