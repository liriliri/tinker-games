import { Mesh } from 'three'
import { assets } from '../../../lib/models/assets'
import { createInstance } from '../../defineModel'
import { armcoGateGeometry } from './armcoGate'
import { armcoPostGeometry, armcoPostMaterial } from './armcoPost'
import {
  debrisFencePostGeometry,
  debrisFencePostMaterial,
} from './debrisFencePost'

const variants = {
  armco: {
    geometryKey: 'env/railpost',
    geometry: armcoPostGeometry,
    materialKey: 'env/railpost',
    material: armcoPostMaterial,
  },
  'armco-gate': {
    geometryKey: 'env/railgate',
    geometry: armcoGateGeometry,
    materialKey: 'env/railpost',
    material: armcoPostMaterial,
  },
  'debris-fence': {
    geometryKey: 'env/fencepost',
    geometry: debrisFencePostGeometry,
    materialKey: 'env/fencepost',
    material: debrisFencePostMaterial,
  },
} as const

export type TracksidePostType = keyof typeof variants

export interface TracksidePostOptions {
  type: TracksidePostType
  height?: number
  detail?: 'full' | 'compact'
}

/** The default geometries and materials are shared with instanced track scenery. */
export function tracksidePostParts({
  type,
  height,
  detail = 'full',
}: TracksidePostOptions) {
  if (height !== undefined && (!Number.isFinite(height) || height <= 0)) {
    throw new RangeError('Invalid trackside post height')
  }
  const variant = variants[type]
  const compact = type === 'debris-fence' && detail === 'compact'
  const geometry = assets.geometry(
    compact ? 'env/fencepost/compact' : variant.geometryKey,
    () => variant.geometry(compact),
  )
  const material = assets.material(variant.materialKey, variant.material)
  if (height === undefined) return { geometry, material, owned: false }

  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  const resized = geometry
    .clone()
    .scale(1, height / (bounds.max.y - bounds.min.y), 1)
  return { geometry: resized, material, owned: true }
}

export function createTracksidePost(options: TracksidePostOptions) {
  const { geometry, material, owned } = tracksidePostParts(options)
  const mesh = new Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  return createInstance(mesh, {
    origin: 'ground',
    owned: () => (owned ? [geometry] : []),
  })
}
