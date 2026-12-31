import { Box3, BufferAttribute, Quaternion, Vector3 } from 'three'
import { Circuit } from './circuit'
import type { PreparedCircuitLayout } from './circuitLayout'
import type { TrackDefinition } from './types'
import { Environment } from './world/environment'
import type {
  Bounds2D,
  CorridorData,
  StandPlacement,
} from './world/environment/common'
import {
  planExteriorAccess,
  type ExteriorAccessPlan,
} from './world/parts/accessRoads'
import { sampleTerrainGridHeight } from './world/parts/terrainMesh'

type Point = Pick<Vector3, 'x' | 'y' | 'z'>
type StandSurvey = {
  p: Point
  side: number
  foundationDepth: number
  sm: Omit<StandPlacement['sm'], 'position' | 'tangent' | 'right'> & {
    position: Point
    tangent: Point
    right: Point
  }
}

export interface ExteriorAccessSurvey {
  bounds: Bounds2D
  corridor: CorridorData
  x: number[]
  z: number[]
  positions: Float32Array
  exclusions: { min: Point; max: Point }[]
  stands: readonly StandSurvey[]
}

export interface ExteriorAccessPlanData {
  site: Omit<ExteriorAccessPlan['site'], 'origin' | 'yaw'> & {
    origin: Point
    yaw: [number, number, number, number]
  }
  main: Point[][]
  join: Point
}

export function exteriorAccessSurvey(env: Environment): ExteriorAccessSurvey {
  const { mesh, x, z } = env.terrain!
  return {
    bounds: env.bounds,
    corridor: env.corr,
    x,
    z,
    positions: mesh.geometry.getAttribute('position').array as Float32Array,
    exclusions: env.accessBounds.map(({ min, max }) => ({ min, max })),
    stands: env._stands ?? [],
  }
}

export function surveyExteriorAccess(
  track: TrackDefinition,
  layout: PreparedCircuitLayout,
  survey: ExteriorAccessSurvey,
): ExteriorAccessPlanData | undefined {
  const circuit = new Circuit({ track, layout })
  const env = new Environment(circuit)
  env.bounds = survey.bounds
  env.corr = survey.corridor
  const positions = new BufferAttribute(survey.positions, 3)
  env.terrainHeightAt = (x, z) =>
    sampleTerrainGridHeight(survey.x, survey.z, positions, x, z)
  for (const { min, max } of survey.exclusions)
    env.accessBounds.push(
      new Box3(new Vector3().copy(min), new Vector3().copy(max)),
    )
  env._stands = survey.stands.map(({ p, sm, side, foundationDepth }) => ({
    p: new Vector3().copy(p),
    sm: {
      ...sm,
      position: new Vector3().copy(sm.position),
      tangent: new Vector3().copy(sm.tangent),
      right: new Vector3().copy(sm.right),
    },
    side,
    foundationDepth,
  }))
  const plan = planExteriorAccess(env)
  if (!plan) return
  return {
    site: { ...plan.site, yaw: plan.site.yaw.toArray() },
    main: plan.main,
    join: plan.join,
  }
}

export function restoreExteriorAccess(
  plan: ExteriorAccessPlanData,
): ExteriorAccessPlan {
  return {
    site: {
      ...plan.site,
      origin: new Vector3().copy(plan.site.origin),
      yaw: new Quaternion().fromArray(plan.site.yaw),
    },
    main: plan.main.map((row) => row.map((point) => new Vector3().copy(point))),
    join: new Vector3().copy(plan.join),
  }
}

export { planExteriorAccess }
