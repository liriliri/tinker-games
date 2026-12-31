import {
  worldPartitionJobs,
  type ChunkWorldOptions,
  type WorldChunkRule,
} from 'tinker-share/lib/models/worldChunk'
import type { Object3D } from 'three'
import { prepareCircuitLayout } from 'tinker-share/scenes/track/circuitLayout'
import {
  exteriorAccessSurvey,
  planExteriorAccess,
  restoreExteriorAccess,
} from 'tinker-share/scenes/track/exteriorAccessSurvey'
import type { TrackDefinition } from 'tinker-share/scenes/track'
import type { Environment } from 'tinker-share/scenes/track/world/environment'
import type { PreparedTrack } from './preparationTypes'
import { enqueuePreparation } from './preparationQueue'

const tracks = new WeakMap<TrackDefinition, Promise<PreparedTrack>>()

export function prepareTrack(track: TrackDefinition): Promise<PreparedTrack> {
  const cached = tracks.get(track)
  if (cached) return cached
  const { ready } = enqueuePreparation({ kind: 'track', track }, 2)
  const task = ready
    .then((result) => result.track)
    .catch(() => ({ layout: prepareCircuitLayout(track) }))
    .catch((error) => {
      tracks.delete(track)
      throw error
    })
  tracks.set(track, task)
  return task
}

export async function prepareExteriorAccess(
  env: Environment,
  track: TrackDefinition,
  { layout }: PreparedTrack,
) {
  try {
    const { ready } = enqueuePreparation(
      { kind: 'exterior', track, layout, survey: exteriorAccessSurvey(env) },
      2,
    )
    const { plan } = await ready
    return plan ? restoreExteriorAccess(plan) : undefined
  } catch {
    return planExteriorAccess(env)
  }
}

export async function prepareWorldPartitions<TRule extends WorldChunkRule>(
  roots: readonly Object3D[],
  options: Pick<
    ChunkWorldOptions<unknown, TRule>,
    'protect' | 'ruleFor' | 'meshChunkCount'
  >,
) {
  if (typeof Worker === 'undefined') return
  const jobs = worldPartitionJobs(roots, options)
  if (!jobs.size) return
  try {
    const { ready } = enqueuePreparation(
      { kind: 'chunks', meshes: [...jobs.values()] },
      2,
    )
    const { partitions } = await ready
    return new Map(
      [...jobs.keys()].map((mesh, index) => [mesh, partitions[index]]),
    )
  } catch {
    return undefined
  }
}
