import { Mesh, Vector2, Vector3, type DataTexture } from 'three'
import {
  cached,
  readCache,
  type MaterialMaps,
} from '../../../../../lib/textures/surface'
import {
  packTexture,
  textureTransfers,
  unpackTexture,
  type TexturePixels,
} from '../../../../../lib/textures/textureTransfer'
import { buildTrafficCar, type TrafficCarOptions } from '../body'

export type PackedTrafficTexture =
  | { kind: 'texture'; pixels: TexturePixels }
  | {
      kind: 'maps'
      map: TexturePixels
      normalMap: TexturePixels
      ormMap: TexturePixels
      size: number
      worldSize: number
      meanColor: [number, number, number]
      normalScale: [number, number]
    }

export type TrafficTextureBundle = Record<string, PackedTrafficTexture>

function isTexture(value: unknown): value is DataTexture {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { isTexture?: boolean }).isTexture === true
  )
}

function isMaterialMaps(value: unknown): value is MaterialMaps {
  return (
    typeof value === 'object' &&
    value !== null &&
    'map' in value &&
    'normalMap' in value &&
    'ormMap' in value
  )
}

/**
 * Bake all procedural textures used by a traffic car kind in a worker.
 * Returns only the entries added by this call so multiple kinds can share
 * common maps (fabric, rubber, trim grain, rear defogger).
 */
export function bakeTrafficTextures(
  kind: Parameters<typeof buildTrafficCar>[0],
  options?: TrafficCarOptions,
): TrafficTextureBundle {
  const before = new Set(readCache().keys())
  const car = buildTrafficCar(kind, options)
  car.root.traverse((node) => {
    if (!(node instanceof Mesh)) return
    node.geometry.dispose()
    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material]
    for (const material of materials) material.dispose()
  })

  const bundle: TrafficTextureBundle = {}
  for (const [key, value] of readCache()) {
    if (before.has(key)) continue
    if (isTexture(value)) {
      bundle[key] = { kind: 'texture', pixels: packTexture(value) }
    } else if (isMaterialMaps(value)) {
      bundle[key] = {
        kind: 'maps',
        map: packTexture(value.map),
        normalMap: packTexture(value.normalMap),
        ormMap: packTexture(value.ormMap),
        size: value.size,
        worldSize: value.worldSize,
        meanColor: value.meanColor.toArray(),
        normalScale: value.normalScale.toArray(),
      }
    }
  }
  return bundle
}

export function trafficTextureTransfers(
  bundle: TrafficTextureBundle,
): Transferable[] {
  const list = new Set<Transferable>()
  for (const entry of Object.values(bundle)) {
    const maps =
      entry.kind === 'texture'
        ? [entry.pixels]
        : [entry.map, entry.normalMap, entry.ormMap]
    for (const pixels of maps) {
      for (const item of textureTransfers(pixels)) list.add(item)
    }
  }
  return [...list]
}

export function installTrafficTextures(bundle: TrafficTextureBundle): void {
  for (const [key, entry] of Object.entries(bundle)) {
    if (entry.kind === 'texture') {
      cached(key, () => unpackTexture(entry.pixels))
    } else {
      cached(key, (): MaterialMaps => {
        const map = unpackTexture(entry.map) as DataTexture
        const normalMap = unpackTexture(entry.normalMap) as DataTexture
        const ormMap = unpackTexture(entry.ormMap) as DataTexture
        return {
          map,
          normalMap,
          ormMap,
          get aoMap() {
            return this.ormMap
          },
          get roughnessMap() {
            return this.ormMap
          },
          get metalnessMap() {
            return this.ormMap
          },
          size: entry.size,
          worldSize: entry.worldSize,
          meanColor: new Vector3(...entry.meanColor),
          normalScale: new Vector2(...entry.normalScale),
        }
      })
    }
  }
}
