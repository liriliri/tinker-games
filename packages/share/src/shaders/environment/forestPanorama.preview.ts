import * as T from 'three'
import { uniform } from 'three/tsl'
import { bakeForest } from '../../lib/rendering/forestPanorama'
import { sample } from '../../preview/shaderHelpers'
import type { Preview } from '../../preview/shaders'
import { forestPanorama } from './forestPanorama.tsl'

export default function preview(): Preview {
  const map = bakeForest({ trees: 'pine', vegetationDensity: 1 }, '3')
  const brightness = uniform(1)
  const material = forestPanorama.createMaterial(map, brightness)
  // Show a sector at its native aspect ratio, centred on the wrap seam.
  material.vertexNode = null
  material.side = T.FrontSide
  const geometry = new T.PlaneGeometry(3.6, 0.9)
  const uv = geometry.getAttribute('uv')
  const mesh = new T.Mesh(geometry, material)
  let previous = 'pine:1:3'
  function pan(degrees: number) {
    for (let i = 0; i < uv.count; i++)
      uv.setX(i, degrees / 360 + geometry.attributes.position.getX(i) / 3.6 / 8)
    uv.needsUpdate = true
  }
  pan(0)
  return {
    ...sample(mesh, () => map.dispose()),
    parameters: {
      trees: {
        label: 'Trees',
        initial: 'Pine',
        choices: { Pine: 'pine', Broadleaf: 'broadleaf', Autumn: 'autumn' },
      },
      density: { label: 'Density', initial: 1, min: 0.1, max: 1, step: 0.05 },
      seed: { label: 'Seed', initial: 3, min: 0, max: 100, step: 1 },
      azimuth: { label: 'Azimuth', initial: 0, min: -180, max: 180, step: 1 },
      brightness: {
        label: 'Brightness',
        initial: 1,
        min: 0.25,
        max: 3,
        step: 0.05,
      },
    },
    applyParameters(values) {
      pan(Number(values.azimuth))
      brightness.value = Number(values.brightness)
      const key = [values.trees, values.density, values.seed].join(':')
      if (key === previous) return
      previous = key
      bakeForest(
        {
          trees: values.trees === 'pine' ? 'pine' : 'broadleaf',
          season: values.trees === 'autumn' ? 'autumn' : undefined,
          vegetationDensity: Number(values.density),
        },
        String(values.seed),
        map,
      )
    },
  }
}
