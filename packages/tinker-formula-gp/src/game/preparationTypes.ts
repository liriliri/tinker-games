import type { WorldPartitionInput } from 'tinker-share/lib/models/worldChunk'
import type { PreparedCircuitLayout } from 'tinker-share/scenes/track/circuitLayout'
import type { TrackDefinition } from 'tinker-share/scenes/track'
import type { PreparedTerrain } from 'tinker-share/scenes/track/world/environment'
import type {
  ExteriorAccessPlanData,
  ExteriorAccessSurvey,
} from 'tinker-share/scenes/track/exteriorAccessSurvey'
import type {
  BakedTexture,
  TextureRequest,
} from './rendering/textures/textureJobs'

export type PreparationJob =
  | { kind: 'texture'; texture: TextureRequest }
  | { kind: 'track'; track: TrackDefinition }
  | { kind: 'chunks'; meshes: WorldPartitionInput[] }
  | {
      kind: 'exterior'
      track: TrackDefinition
      layout: PreparedCircuitLayout
      survey: ExteriorAccessSurvey
    }

export interface PreparedTrack {
  layout: PreparedCircuitLayout
  terrain?: PreparedTerrain
  ai?: { offsets: Float32Array; limit: number }
}

export type PreparationResult =
  | { kind: 'texture'; texture: BakedTexture }
  | { kind: 'track'; track: PreparedTrack }
  | { kind: 'chunks'; partitions: (Uint32Array[] | null)[] }
  | { kind: 'exterior'; plan?: ExteriorAccessPlanData }

export type PreparationReply = { result: PreparationResult } | { error: string }
