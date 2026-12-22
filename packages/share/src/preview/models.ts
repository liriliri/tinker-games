import type {
  ModelDefinition,
  ModelInfo,
  ModelInstance,
  ModelParameters,
} from '../models/types'

export type ModelOptions = Record<string, string | number>
type CatalogInstance = ModelInstance & { parameters?: ModelParameters }

const catalogs = import.meta.glob<Record<string, ModelInfo>>(
  '../models/**/models.ts',
  {
    eager: true,
    import: 'default',
  },
)
const loaders = import.meta.glob<Record<string, ModelDefinition<ModelOptions>>>(
  '../models/**/index.ts',
)
const ids = new Set<string>()
export const models = Object.entries(catalogs).flatMap(([path, catalog]) => {
  const load = loaders[path.replace(/models\.ts$/, 'index.ts')]
  return Object.entries(catalog).map(([key, info]) => {
    const { category, group, id, name, tags = [] } = info
    if (ids.has(id)) throw new Error(`Duplicate model id: ${id}`)
    ids.add(id)
    const search = [category, group, id, name, ...tags].join(' ').toLowerCase()
    return {
      ...info,
      search,
      async create(options?: ModelOptions): Promise<CatalogInstance> {
        const model = (await load())[key]
        if (model?.id !== id)
          throw new Error(`Missing model export: ${path}#${key}`)
        await model.ready
        const instance = model.createPreview?.(options) ?? model.create(options)
        return { ...instance, parameters: model.parameters }
      },
    }
  })
})
export type Model = (typeof models)[number]
