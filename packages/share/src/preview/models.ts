import { models as catalog } from '../models/catalog'
import type {
  ModelInstance,
  ModelOptions,
  ModelParameters,
} from '../models/types'

export type { ModelOptions }

type CatalogInstance = ModelInstance & { parameters?: ModelParameters }

// The viewer adds what the catalog leaves out: preview instances and the
// parameters panel. The catalog itself only enumerates and loads.
export const models = catalog.map(({ load, ...info }) => ({
  ...info,
  async create(options?: ModelOptions): Promise<CatalogInstance> {
    const model = await load()
    await model.ready
    const instance = model.createPreview?.(options) ?? model.create(options)
    return { ...instance, parameters: model.parameters }
  },
}))
export type Model = (typeof models)[number]
