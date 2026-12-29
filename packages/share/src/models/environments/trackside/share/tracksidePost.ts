import { assets } from '../../../../lib/models/assets'
import { armcoGateGeometry, armcoGateSpec } from '../armcoGate'
import { armcoPostGeometry, armcoPostSpec } from '../armcoPost'
import {
  debrisFencePostGeometry,
  debrisFencePostSpec,
} from '../debrisFencePost'

const variants = {
  armco: { spec: armcoPostSpec, compact: () => armcoPostGeometry(true) },
  'armco-gate': { spec: armcoGateSpec, compact: () => armcoGateGeometry(true) },
  'debris-fence': {
    spec: debrisFencePostSpec,
    compact: () => debrisFencePostGeometry(true),
  },
} as const

type TracksidePostType = keyof typeof variants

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
  const compact = detail === 'compact'
  const geometry = assets.geometry(
    variant.spec.geometryKey + (compact ? '/compact' : ''),
    compact ? variant.compact : variant.spec.build,
  )
  const material = assets.material(
    variant.spec.materialKey,
    variant.spec.surface,
  )
  if (height === undefined) return { geometry, material, owned: false }

  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  const resized = geometry
    .clone()
    .scale(1, height / (bounds.max.y - bounds.min.y), 1)
  return { geometry: resized, material, owned: true }
}
