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
import type { Model } from './models'

const samples: [
  group: string,
  id: string,
  name: string,
  bake: (options: { size: number }) => MaterialMaps,
][] = [
  ['Surfaces', 'carbon-fibre', 'Carbon Fibre', carbonFibre],
  ['Surfaces', 'brushed-metal', 'Brushed Metal', brushedMetal],
  ['Surfaces', 'fabric', 'Fabric', fabric],
  ['Surfaces', 'rubber', 'Rubber', rubber],
  ['Road', 'asphalt', 'Asphalt', asphalt],
  ['Road', 'concrete', 'Concrete', concrete],
  ['Road', 'kerb-stripe', 'Kerb Stripe', kerbStripe],
  ['Road', 'painted-line', 'Painted Line', paintedLine],
  ['Terrain', 'grass', 'Grass', grass],
  ['Terrain', 'gravel', 'Gravel', gravel],
]

export function materials(renderer: T.WebGLRenderer): Model[] {
  // Keep studio reflections local to the samples so model lighting stays unchanged.
  let studio: T.Texture | undefined
  function environment() {
    if (!studio) {
      const room = new RoomEnvironment()
      const pmrem = new T.PMREMGenerator(renderer)
      studio = pmrem.fromScene(room).texture
      room.dispose()
      pmrem.dispose()
    }
    return studio
  }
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
      const material = new T.MeshStandardMaterial(
        mapsToMaterial(bake({ size: 512 }), {
          envMap: environment(),
          envMapIntensity: 0.68,
        }),
      )
      return {
        root: new T.Mesh(geometry, material),
        anchors: {},
        animations: {},
        dispose() {
          geometry.dispose()
          material.dispose()
        },
      }
    },
  }))
}
