import { partitionWorldMesh } from 'tinker-share/lib/models/worldChunk'
import { assets } from 'tinker-share/lib/models/assets'
import { Circuit } from 'tinker-share/scenes/track/circuit'
import { prepareCircuitLayout } from 'tinker-share/scenes/track/circuitLayout'
import { surveyExteriorAccess } from 'tinker-share/scenes/track/exteriorAccessSurvey'
import { Environment } from 'tinker-share/scenes/track/world/environment'
import { buildRacingLine } from './car/racingLine'
import {
  bakedTextureTransfers,
  getTextureJob,
  releaseBakedTexture,
} from './rendering/textures/textureJobs'
import type {
  PreparationJob,
  PreparationReply,
  PreparationResult,
} from './preparationTypes'

function prepare(job: PreparationJob): [PreparationResult, Transferable[]] {
  switch (job.kind) {
    case 'texture': {
      const texture = getTextureJob(job.texture).bake()
      return [{ kind: 'texture', texture }, bakedTextureTransfers(texture)]
    }
    case 'exterior': {
      const plan = surveyExteriorAccess(job.track, job.layout, job.survey)
      return [{ kind: 'exterior', plan }, []]
    }
    case 'chunks': {
      const partitions = job.meshes.map(partitionWorldMesh)
      return [
        { kind: 'chunks', partitions },
        partitions.flatMap(
          (buckets) => buckets?.map((bucket) => bucket.buffer) ?? [],
        ),
      ]
    }
    case 'track': {
      const layout = prepareCircuitLayout(job.track)
      const environment = new Environment(
        new Circuit({ track: job.track, layout }),
      )
      const terrain = environment.prepareTerrain()
      const offsets = buildRacingLine(layout)
      const ai = { offsets, limit: offsets.limit }
      const { pos, uv, col, fieldDistance } = terrain.buffers
      return [
        { kind: 'track', track: { layout, terrain, ai } },
        [
          layout.brakeProfile.buffer,
          offsets.buffer,
          pos.buffer,
          uv.buffer,
          col.buffer,
          fieldDistance.buffer,
          terrain.field.y.buffer,
          terrain.field.d.buffer,
          ...Object.values(terrain.corridor).flatMap((value) =>
            ArrayBuffer.isView(value) ? [value.buffer] : [],
          ),
        ],
      ]
    }
  }
}

self.onmessage = ({ data }: MessageEvent<PreparationJob>) => {
  let result: PreparationResult | undefined
  try {
    const prepared = prepare(data)
    result = prepared[0]
    const reply: PreparationReply = { result }
    self.postMessage(reply, { transfer: prepared[1] })
  } catch (error) {
    if (result?.kind === 'texture') releaseBakedTexture(result.texture)
    const reply: PreparationReply = { error: String(error) }
    self.postMessage(reply)
  } finally {
    if (data.kind === 'texture') assets.dispose()
  }
}
