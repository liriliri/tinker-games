import type { TextureDefinition, TextureInfo } from './types'

const catalogs = import.meta.glob<Record<string, TextureInfo>>(
  './*/textures.ts',
  {
    eager: true,
    import: 'default',
  },
)
const loaders = import.meta.glob<Record<string, TextureDefinition>>([
  './*/*.ts',
  '!./*/textures.ts',
  '!./share/*.ts',
])
const ids = new Set<string>()
export const textures = Object.entries(catalogs).flatMap(([path, catalog]) =>
  Object.entries(catalog).map(([key, info]) => {
    const { id, name, category, type, tags = [] } = info
    const file = path.replace(/textures\.ts$/, key + '.ts')
    const load = loaders[file]
    if (!load) throw new Error(`Missing texture module: ${file}`)
    if (ids.has(id)) throw new Error(`Duplicate texture id: ${id}`)
    ids.add(id)
    return {
      ...info,
      search: [category, type, id, name, ...tags].join(' ').toLowerCase(),
      async load() {
        const texture = (await load())[key]
        if (texture?.id !== id || texture.type !== type)
          throw new Error(`Missing texture export: ${file}#${key}`)
        return texture
      },
    }
  }),
)
