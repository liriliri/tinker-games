import * as T from 'three'
import { PMREMGenerator, type WebGPURenderer } from 'three/webgpu'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { createBaker } from '../lib/textures/bakeTexture'
import { textures } from '../textures/catalog'
import { mapsToMaterial, type MaterialMaps } from '../lib/textures/surface'
import type { SurfaceMaps } from '../lib/textures/texture'
import type {
  PhotoSurface,
  TextureInfo,
  TextureResult,
} from '../textures/types'
import type { Model } from './models'

export function studioEnvironment(renderer: WebGPURenderer) {
  // Keep studio reflections local to the samples so model lighting stays unchanged.
  let studio: T.Texture | undefined
  return function environment() {
    if (!studio) {
      const room = new RoomEnvironment()
      const pmrem = new PMREMGenerator(renderer)
      studio = pmrem.fromScene(room).texture
      room.dispose()
      pmrem.dispose()
    }
    return studio
  }
}

/** Photo surfaces carry albedo + normal only; baked ones may pack ORM. */
function surfaceParams(result: MaterialMaps | SurfaceMaps | PhotoSurface) {
  if ('ormMap' in result) return mapsToMaterial(result)
  if ('roughnessMap' in result)
    return {
      map: result.map,
      roughnessMap: result.roughnessMap,
      normalMap: result.normalMap,
    }
  return { map: result.map, normalMap: result.normalMap }
}

function previewMesh(
  info: TextureInfo,
  result: TextureResult,
  environment: () => T.Texture,
) {
  if ((info.type === 'surface' || info.type === 'photo') && 'map' in result) {
    const geometry = new T.SphereGeometry(1, 128, 80)
    // Repeat through UVs, keeping the original texture shared and unchanged.
    const tiles = info.preview?.tiles ?? 1
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, uv.getX(i) * 2 * tiles, uv.getY(i) * tiles)
    const material = new T.MeshStandardMaterial({
      ...surfaceParams(result),
      metalness: 'metalnessMap' in result ? 1 : 0,
      envMap: environment(),
      envMapIntensity: 0.68,
    })
    if (info.preview?.normalScale !== undefined)
      material.normalScale.setScalar(info.preview.normalScale)
    return new T.Mesh(geometry, material)
  }
  // Keep decals, masks and sprite atlases in their native aspect ratio.
  const map =
    'map' in result ? result.map : 'texture' in result ? result.texture : result
  const image = map.image as { width: number; height: number }
  const geometry = new T.PlaneGeometry(image.width / image.height, 1)
  const material = new T.MeshBasicMaterial({
    map,
    transparent: true,
    side: T.DoubleSide,
    toneMapped: false,
  })
  return new T.Mesh(geometry, material)
}

// The preview bakes while the viewer stays interactive, so it keeps the
// work off the render thread. The worker resolves recipes through the full
// catalogue.
const bake = createBaker(
  () =>
    new Worker(new URL('./texture.worker.ts', import.meta.url), {
      type: 'module',
    }),
)

export function materials(environment: () => T.Texture): Model[] {
  return [...textures]
    .sort((a, b) => Number(b.type === 'surface') - Number(a.type === 'surface'))
    .map((info) => {
      const { id, name, category, search } = info
      const group =
        category === 'materials'
          ? 'Surfaces'
          : category[0].toUpperCase() + category.slice(1)
      return {
        category: 'Materials',
        group,
        id,
        name,
        search: group.toLowerCase() + ' ' + search,
        preview: { elevation: info.type === 'surface' ? 0.18 : 0 },
        async create() {
          const definition = await info.load()
          const { result, dispose } = await bake(definition, {
            size: info.preview?.size,
          })
          const root = previewMesh(info, result, environment)
          return {
            root,
            anchors: {},
            animations: {},
            dispose() {
              root.geometry.dispose()
              root.material.dispose()
              dispose()
            },
          }
        },
      }
    })
}
