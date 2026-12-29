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
