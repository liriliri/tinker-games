import { brushedMetal } from '../../textures/materials/brushedMetal'
import { concrete } from '../../textures/road/concrete'
import {
  cloneMaps,
  setRepeat,
  type MaterialMaps,
} from '../../textures/share/surface'
import { assets } from './assets'

/**
 * Concrete surface maps, shared by trackside furniture in several families.
 * The registry key keeps one bake alive for the whole scene.
 */
export function concreteMaps(): MaterialMaps {
  return assets.get('env/concreteMaps', () =>
    setRepeat(cloneMaps(concrete.create({ stain: 0.55 })), 1, 1),
  )
}

/**
 * Galvanised brushed-metal maps, shared by gantries, towers and armco.
 */
export function railMaps(): MaterialMaps {
  return assets.get('env/railMaps', () =>
    setRepeat(cloneMaps(brushedMetal.create({ roughBase: 0.45 })), 1, 1),
  )
}
