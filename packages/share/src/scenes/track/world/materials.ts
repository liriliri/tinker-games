import * as THREE from 'three'
import { chainCompile } from 'tinker-share/lib/shaders/chainCompile'
import { asphalt } from 'tinker-share/textures/road/asphalt'
import { concrete } from 'tinker-share/textures/road/concrete'
import { serviceRoadConcrete, trackAsphalt } from '../textures/surfaceOptions'
import { assets } from 'tinker-share/models/vehicles/formula1'
import {
  cloneMaps,
  mapsToMaterial,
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

export function createServiceRoadConcreteMaterial() {
  const maps = tiledMaps('env/serviceConcreteMaps', () =>
    concrete.create(serviceRoadConcrete),
  )
  const material = new THREE.MeshStandardMaterial({
    ...mapsToMaterial(maps),
    normalScale: new THREE.Vector2(0.75, 0.75),
    vertexColors: true,
    roughness: 1,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    dithering: true,
  })
  chainCompile(material, 'matte-service-concrete', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      reflectedLight.directSpecular *= 0.22;
      reflectedLight.indirectSpecular *= 0.22;`,
    )
  })
  return material
}
