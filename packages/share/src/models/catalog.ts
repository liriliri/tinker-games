import type { ModelDefinition, ModelInfo, ModelOptions } from './types'

const catalogs = import.meta.glob<Record<string, ModelInfo>>(
  './**/models.ts',
  {
    eager: true,
    import: 'default',
  },
)
const loaders = import.meta.glob<Record<string, ModelDefinition<ModelOptions>>>(
  './**/index.ts',
)
const ids = new Set<string>()
export const models = Object.entries(catalogs).flatMap(([path, catalog]) => {
  const file = path.replace(/models\.ts$/, 'index.ts')
  const load = loaders[file]
  if (!load) throw new Error(`Missing model module: ${file}`)
  return Object.entries(catalog).map(([key, info]) => {
    const { category, group, id, name, tags = [] } = info
    if (ids.has(id)) throw new Error(`Duplicate model id: ${id}`)
    ids.add(id)
    return {
      ...info,
      search: [category, group, id, name, ...tags].join(' ').toLowerCase(),
      async load() {
        const model = (await load())[key]
        if (model?.id !== id)
          throw new Error(`Missing model export: ${path}#${key}`)
        return model
      },
    }
  })
})
