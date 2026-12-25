import { assets } from '../../../../lib/models/assets'
import { armcoGateSpec } from '../armcoGate'
import { armcoPostSpec } from '../armcoPost'
import {
  debrisFencePostGeometry,
  debrisFencePostSpec,
} from '../debrisFencePost'

const variants = {
  armco: { spec: armcoPostSpec },
  'armco-gate': { spec: armcoGateSpec },
  'debris-fence': { spec: debrisFencePostSpec },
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
  const compact = type === 'debris-fence' && detail === 'compact'
  const geometry = assets.geometry(
    compact ? 'env/fencepost/compact' : variant.spec.geometryKey,
    () => (compact ? debrisFencePostGeometry(true) : variant.spec.build()),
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
