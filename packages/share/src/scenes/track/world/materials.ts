import { asphalt } from 'tinker-share/textures/road/asphalt'
import { trackAsphalt } from '../textures/surfaceOptions'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  cloneMaps,
  setRepeat,
  type MaterialMaps,
} from 'tinker-share/lib/textures/surface'

/** Cache a cloned texture set with its UV repeat set for world-space tiling. */
export function tiledMaps(
  key: string,
  create: () => MaterialMaps,
  repeatU = 1,
  repeatV = repeatU,
): MaterialMaps {
  return assets.get(key, () => setRepeat(cloneMaps(create()), repeatU, repeatV))
}

// Scale aggregate frequency with resolution so individual chips still span
// several texels. Both the baked pixels and the tiled clones need distinct keys.
export function trackAsphaltMaps(
  kind: 'runoff' | 'pit' | 'service',
  preview: boolean,
) {
  const options = trackAsphalt[kind]
  const simplified = preview && kind !== 'service'
  const suffix = simplified ? '/preview' : ''
  return tiledMaps(`env/${kind}Maps${suffix}`, () =>
    asphalt.create(
      simplified
        ? { ...options, size: 256, coarse: 0.25, key: options.key + suffix }
        : options,
    ),
  )
}
