import * as T from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { brushedMetal } from '../textures/materials/brushedMetal'
import { carbonFibre } from '../textures/materials/carbonFibre'
import { fabric } from '../textures/materials/fabric'
import { rubber } from '../textures/materials/rubber'
import { asphalt } from '../textures/road/asphalt'
import { concrete } from '../textures/road/concrete'
import { kerbStripe } from '../textures/road/kerbStripe'
import { paintedLine } from '../textures/road/paintedLine'
import { grass } from '../textures/terrain/grass'
import { gravel } from '../textures/terrain/gravel'
import { mapsToMaterial, type MaterialMaps } from '../textures/share/surface'
import { createBrickMaps } from '../textures/materials/brick'
import { createSteelMaps } from '../textures/materials/steel'
import { createSlabMaps } from '../textures/materials/slab'
import { createConcreteMaps } from '../textures/materials/pouredConcrete'
import { createRockMaps } from '../textures/terrain/rock'
import type { SurfaceMaps } from '../textures/share/texture'
import type { Model } from './models'

// Separate-channel maps belong to the caller. Packed ORM maps use the shared cache.
function separateMaps(bake: () => SurfaceMaps, strength: number, tiles = 1) {
  return () => {
    const maps = bake()
    for (const texture of Object.values(maps)) texture.repeat.set(tiles, tiles)
    return { ...maps, normalScale: new T.Vector2(strength, strength) }
  }
}

const samples: [
  group: string,
  id: string,
  name: string,
  bake: (options: { size: number }) => MaterialMaps | SurfaceMaps,
][] = [
  ['Surfaces', 'carbon-fibre', 'Carbon Fibre', carbonFibre],
  ['Surfaces', 'brushed-metal', 'Brushed Metal', brushedMetal],
  ['Surfaces', 'fabric', 'Fabric', fabric],
  ['Surfaces', 'rubber', 'Rubber', rubber],
  ['Surfaces', 'brick', 'Brick', separateMaps(createBrickMaps, 0.95, 4)],
  ['Surfaces', 'steel', 'Steel Plate', separateMaps(createSteelMaps, 0.55, 3)],
  ['Surfaces', 'slab', 'Concrete Slab', separateMaps(createSlabMaps, 0.95, 2)],
  [
    'Surfaces',
    'poured-concrete',
    'Poured Concrete',
    separateMaps(createConcreteMaps, 0.28),
  ],
  ['Road', 'asphalt', 'Asphalt', asphalt],
  ['Road', 'concrete', 'Concrete', concrete],
  ['Road', 'kerb-stripe', 'Kerb Stripe', kerbStripe],
  ['Road', 'painted-line', 'Painted Line', paintedLine],
  ['Terrain', 'rock', 'Rock', separateMaps(createRockMaps, 0.45)],
  ['Terrain', 'grass', 'Grass', grass],
  ['Terrain', 'gravel', 'Gravel', gravel],
]

export function studioEnvironment(renderer: T.WebGLRenderer) {
  // Keep studio reflections local to the samples so model lighting stays unchanged.
  let studio: T.Texture | undefined
  return function environment() {
    if (!studio) {
      const room = new RoomEnvironment()
      const pmrem = new T.PMREMGenerator(renderer)
      studio = pmrem.fromScene(room).texture
      room.dispose()
      pmrem.dispose()
    }
    return studio
  }
}

export function materials(environment: () => T.Texture): Model[] {
  return samples.map(([group, id, name, bake]) => ({
    category: 'Materials',
    group,
    id,
    name,
    search: [group, id, name].join(' ').toLowerCase(),
    preview: { elevation: 0.18 },
    async create() {
      const geometry = new T.SphereGeometry(1, 128, 80)
      // Two tiles around the equator keep texels square without changing cached maps.
      const uv = geometry.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 2)
      const maps = bake({ size: 512 })
      const material = new T.MeshStandardMaterial({
        ...('ormMap' in maps ? mapsToMaterial(maps) : maps),
        metalness: 'metalnessMap' in maps ? 1 : 0,
        envMap: environment(),
        envMapIntensity: 0.68,
      })
      return {
        root: new T.Mesh(geometry, material),
        anchors: {},
        animations: {},
        dispose() {
          geometry.dispose()
          material.dispose()
          if (!('ormMap' in maps)) {
            for (const texture of Object.values(maps))
              if (texture instanceof T.Texture) texture.dispose()
          }
        },
      }
    },
  }))
}
