import * as THREE from 'three'
import { mergeGeometries } from '../../../lib/models/geometry'
import { makeRng } from '../../../lib/textures/noise'
import models from './models'
import { defineProp } from '../../defineModel'
import { bushClumpGeometry } from './share/geometry'
import { foliageMaterial } from './share/materials'

const lobes = [
  { x: -1.42, z: 0.08, width: 1.18, depth: 0.83, height: 1.22 },
  { x: -0.38, z: -0.21, width: 1.25, depth: 0.82, height: 1.68 },
  { x: 0.98, z: -0.15, width: 1.23, depth: 0.76, height: 1.4 },
  { x: 1.76, z: 0.28, width: 0.81, depth: 0.58, height: 1.05 },
  { x: 0.32, z: 0.48, width: 0.95, depth: 0.61, height: 0.92 },
]

export function bushGeometry(detail: 'high' | 'low' = 'high') {
  if (detail === 'low') {
    // Match the detailed clump's footprint and crown height at the LOD seam.
    return bushClumpGeometry(5.4, 1.7, 1.8, true)
      .scale(0.8, 0.75, 0.75)
      .translate(0, 0.12, 0.16)
  }

  const rng = makeRng(351)
  const cards: THREE.PlaneGeometry[] = []
  const colors: number[] = []
  for (const lobe of lobes) {
    const phase = rng() * Math.PI * 2
    for (let i = 0; i < 18; i++) {
      // A ring of low sprays covers the base. Narrower, more horizontal
      // sprays fill the top without repeating the same silhouette at each lobe.
      const azimuth = phase + i * 2.399963 + rng() * 0.36
      const upper = i >= 11
      const radius = upper ? rng.range(0.18, 0.49) : rng.range(0.54, 0.83)
      const lift = upper ? rng.range(0.62, 0.85) : rng.range(0.24, 0.57)
      const spread = rng.range(0.69, 1.04)
      const length = lobe.height * rng.range(0.45, 0.66)
      const angle = upper ? rng.range(0.55, 1.15) : rng.range(-0.28, 0.45)
      const card = new THREE.PlaneGeometry(spread, length, 2, 1)
      const pos = card.attributes.position
      const warmth = rng.range(-0.07, 0.08)
      const brightness = rng.range(0.77, 1.0)
      for (let v = 0; v < pos.count; v++) {
        const u = pos.getX(v) / spread
        const tip = pos.getY(v) / length
        // Fold the edges inward and taper the top of each spray.
        pos.setX(v, pos.getX(v) * (tip > 0 ? 0.78 : 1.0))
        pos.setZ(v, -u * u * 0.24 + tip * 0.09)
        const light = brightness * (0.63 + lift * 0.27 + tip * 0.13)
        colors.push(light * (1 + warmth), light, light * (1 - warmth))
      }
      card
        .rotateX(angle)
        .rotateY(azimuth)
        .translate(
          lobe.x + Math.sin(azimuth) * lobe.width * radius,
          lobe.height * lift,
          lobe.z + Math.cos(azimuth) * lobe.depth * radius,
        )
      card.computeVertexNormals()
      cards.push(card)
    }
  }
  const geometry = mergeGeometries(cards)
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  for (const card of cards) card.dispose()
  return geometry
}

export const bush = defineProp(models.bush, {
  geometryKey: 'model/bush',
  materialKey: 'model/foliage',
  build: () => bushGeometry(),
  surface: foliageMaterial,
})
