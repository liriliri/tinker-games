import type { ShaderDefinition, ShaderInfo } from './types'

const catalogs = import.meta.glob<Record<string, ShaderInfo>>(
  './*/shaders.ts',
  {
    eager: true,
    import: 'default',
  },
)
const loaders = import.meta.glob<Record<string, ShaderDefinition>>([
  './*/*.ts',
  '!./*/shaders.ts',
  '!./share/*.ts',
])
const ids = new Set<string>()
export const shaders = Object.entries(catalogs).flatMap(([path, catalog]) =>
  Object.entries(catalog).map(([key, info]) => {
    const { id, name, category, type, tags = [] } = info
    const file = path.replace(/shaders\.ts$/, key + '.ts')
    const load = loaders[file]
    if (!load) throw new Error(`Missing shader module: ${file}`)
    if (ids.has(id)) throw new Error(`Duplicate shader id: ${id}`)
    ids.add(id)
    return {
      ...info,
      search: [category, type, id, name, ...tags].join(' ').toLowerCase(),
      async load() {
        const shader = (await load())[key]
        if (shader?.id !== id || shader.type !== type)
          throw new Error(`Missing shader export: ${file}#${key}`)
        return shader
      },
    }
  }),
)
