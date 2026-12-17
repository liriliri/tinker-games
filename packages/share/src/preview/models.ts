import type { ModelDefinition, ModelInfo } from '../models/types'

const catalogs = import.meta.glob<Record<string, ModelInfo>>(
  '../models/**/models.ts',
  {
    eager: true,
    import: 'default',
  },
)
const loaders = import.meta.glob<Record<string, ModelDefinition<never>>>(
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
      async create() {
        const model = (await load())[key]
        if (model?.id !== id)
          throw new Error(`Missing model export: ${path}#${key}`)
        await model.ready
        return model.create()
      },
    }
  })
})
export type Model = (typeof models)[number]
